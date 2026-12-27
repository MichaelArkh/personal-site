import React, { useEffect, useRef, useState } from 'react';
import {
    Box,
    Card,
    Chip,
    CircularProgress,
    Collapse,
    IconButton,
    InputAdornment,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import { AutoAwesome, Close, Send } from '@mui/icons-material';
import DOMPurify from 'dompurify';

interface ChatMessage {
    role: 'user' | 'assistant';
    content: string;
}

interface RagChatBoxProps {
    apiBase?: string;
}

const DEFAULT_API_BASE = import.meta.env.VITE_RAG_API_URL || 'https://ai.mgelsk.com';

const SAMPLE_QUESTIONS = [
    'What does Michael do at Fidelity?',
    'What papers did he publish?',
    'What projects has Michael built?',
];

function escapeHtml(str: string): string {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function markdownToSafeHtml(md: string): string {
    const codeBlocks: string[] = [];
    let text = md.replace(/```(?:\w*)\n([\s\S]*?)```/g, (_, code: string) => {
        const idx = codeBlocks.length;
        codeBlocks.push(`<pre><code>${escapeHtml(code.trimEnd())}</code></pre>`);
        return `@@CODEBLOCK_${idx}@@`;
    });

    text = escapeHtml(text);

    const inline = (s: string) =>
        s
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(
                /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
                '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
            )
            .replace(
                /(^|[\s(])(https?:\/\/[^\s)<]+?)([.,;:!?]*)(?=$|[\s)<])/g,
                '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>$3'
            )
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');

    const lines = text.split('\n');
    const html: string[] = [];
    let listType: 'ul' | 'ol' | null = null;

    const closeList = () => {
        if (listType) {
            html.push(`</${listType}>`);
            listType = null;
        }
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            closeList();
            continue;
        }
        if (/^@@CODEBLOCK_\d+@@$/.test(line)) {
            closeList();
            html.push(line);
            continue;
        }
        const heading = line.match(/^(#{1,3})\s+(.*)$/);
        if (heading) {
            closeList();
            const lvl = heading[1].length;
            html.push(`<h${lvl}>${inline(heading[2])}</h${lvl}>`);
            continue;
        }
        const ul = line.match(/^[-*•]\s+(.*)$/);
        if (ul) {
            if (listType !== 'ul') {
                closeList();
                html.push('<ul>');
                listType = 'ul';
            }
            html.push(`<li>${inline(ul[1])}</li>`);
            continue;
        }
        const ol = line.match(/^\d+\.\s+(.*)$/);
        if (ol) {
            if (listType !== 'ol') {
                closeList();
                html.push('<ol>');
                listType = 'ol';
            }
            html.push(`<li>${inline(ol[1])}</li>`);
            continue;
        }
        closeList();
        html.push(`<p>${inline(line)}</p>`);
    }
    closeList();

    let rendered = html.join('\n');
    codeBlocks.forEach((block, idx) => {
        rendered = rendered.replace(`@@CODEBLOCK_${idx}@@`, block);
    });

    return DOMPurify.sanitize(rendered, { ADD_ATTR: ['target', 'rel'] });
}

const RagChatBox: React.FC<RagChatBoxProps> = ({ apiBase = DEFAULT_API_BASE }) => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const messagesContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const el = messagesContainerRef.current;
        if (el) {
            el.scrollTop = el.scrollHeight;
        }
    }, [messages]);

    const sendQuestion = async (rawQuestion: string) => {
        const question = rawQuestion.trim();
        if (!question || loading) return;

        const history = messages
            .filter((m) => m.content.trim().length > 0)
            .slice(-6)
            .map(({ role, content }) => ({ role, content: content.slice(0, 1500) }));

        setMessages((prev) => [
            ...prev,
            { role: 'user', content: question },
            { role: 'assistant', content: '' },
        ]);
        setInput('');
        setLoading(true);

        try {
            const base = apiBase.replace(/\/$/, '');
            const res = await fetch(`${base}/api/chat/stream`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question, top_k: 5, history }),
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.detail || `Request failed (${res.status})`);
            }

            if (!res.body) {
                throw new Error('Streaming response unavailable');
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let fullAnswer = '';

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const events = buffer.split('\n\n');
                buffer = events.pop() || '';

                for (const rawEvent of events) {
                    const line = rawEvent.trim();
                    if (!line.startsWith('data:')) continue;
                    const payload = JSON.parse(line.slice(5).trim());

                    if (payload.type === 'token') {
                        fullAnswer += payload.content;
                        setMessages((prev) => {
                            const updated = [...prev];
                            updated[updated.length - 1] = {
                                role: 'assistant',
                                content: fullAnswer,
                            };
                            return updated;
                        });
                    } else if (payload.type === 'error') {
                        throw new Error(payload.detail || 'Stream error');
                    }
                }
            }
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Something went wrong';
            setMessages((prev) => {
                const updated = [...prev];
                updated[updated.length - 1] = {
                    role: 'assistant',
                    content: `Sorry, I couldn't answer right now: ${errMsg}`,
                };
                return updated;
            });
        } finally {
            setLoading(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        void sendQuestion(input);
    };

    const isExpanded = messages.length > 0;

    return (
        <Card
            sx={{
                px: 2,
                py: 1.25,
                borderRadius: 3,
                boxShadow: 2,
            }}
        >
            <Collapse in={isExpanded} unmountOnExit>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        pb: 1,
                        mb: 1,
                        borderBottom: 1,
                        borderColor: 'divider',
                    }}
                >
                    <Stack direction="row" spacing={0.75} alignItems="center">
                        <AutoAwesome color="primary" sx={{ fontSize: 16 }} />
                        <Typography variant="subtitle2" color="text.secondary">
                            Ask AI about Michael
                        </Typography>
                    </Stack>
                    <Tooltip title="Clear & collapse">
                        <IconButton
                            size="small"
                            onClick={() => setMessages([])}
                            disabled={loading}
                            aria-label="Clear and collapse chat"
                        >
                            <Close fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Box>

                <Box
                    ref={messagesContainerRef}
                    sx={{
                        maxHeight: 320,
                        overflowY: 'auto',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1.25,
                        pr: 0.5,
                        mb: 1.5,
                    }}
                >
                    {messages.map((msg, idx) => (
                        <Box
                            key={idx}
                            sx={{
                                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                bgcolor: msg.role === 'user' ? 'primary.main' : 'action.hover',
                                color:
                                    msg.role === 'user'
                                        ? 'primary.contrastText'
                                        : 'text.primary',
                                px: 1.5,
                                py: 0.9,
                                borderRadius: 2,
                                maxWidth: '88%',
                                wordBreak: 'break-word',
                                '& p': { m: 0, mb: 0.75, fontSize: '0.875rem', lineHeight: 1.5 },
                                '& p:last-child': { mb: 0 },
                                '& ul, & ol': {
                                    my: 0.5,
                                    pl: 2.5,
                                    fontSize: '0.875rem',
                                    lineHeight: 1.5,
                                },
                                '& a': {
                                    color: 'primary.main',
                                    textDecoration: 'underline',
                                },
                                '& code': {
                                    fontFamily: 'monospace',
                                    fontSize: '0.8rem',
                                    px: 0.5,
                                    borderRadius: 0.5,
                                    bgcolor: 'action.selected',
                                },
                            }}
                        >
                            {msg.role === 'user' ? (
                                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                                    {msg.content}
                                </Typography>
                            ) : msg.content ? (
                                <div
                                    dangerouslySetInnerHTML={{
                                        __html: markdownToSafeHtml(msg.content),
                                    }}
                                />
                            ) : (
                                <Typography variant="body2" color="text.secondary">
                                    Thinking...
                                </Typography>
                            )}
                        </Box>
                    ))}
                </Box>
            </Collapse>

            <Box
                component="form"
                autoComplete="off"
                onSubmit={handleSubmit}
                sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
            >
                <TextField
                    fullWidth
                    size="small"
                    variant="standard"
                    name="chat-question"
                    autoComplete="off"
                    placeholder="Ask AI anything about Michael..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={loading}
                    slotProps={{
                        htmlInput: {
                            autoComplete: 'off',
                            'aria-label': 'Ask AI a question',
                        },
                        input: {
                            disableUnderline: true,
                            startAdornment: (
                                <InputAdornment position="start">
                                    <AutoAwesome color="primary" sx={{ fontSize: 18, opacity: 0.85 }} />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                <IconButton
                    type="submit"
                    color="primary"
                    size="small"
                    disabled={loading || !input.trim()}
                    aria-label="Send question"
                >
                    {loading ? <CircularProgress size={18} /> : <Send fontSize="small" />}
                </IconButton>
            </Box>

            {!isExpanded && (
                <Stack
                    direction="row"
                    spacing={0.75}
                    flexWrap="wrap"
                    useFlexGap
                    sx={{ mt: 1, pt: 0.75, borderTop: 1, borderColor: 'divider' }}
                >
                    {SAMPLE_QUESTIONS.map((q) => (
                        <Chip
                            key={q}
                            label={q}
                            size="small"
                            variant="outlined"
                            clickable
                            onClick={() => void sendQuestion(q)}
                            sx={{ fontSize: '0.75rem', height: 24 }}
                        />
                    ))}
                </Stack>
            )}
        </Card>
    );
};

export default RagChatBox;
