import React, { useEffect } from 'react';
import {
  BrowserRouter as Router,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import Home from './pages/home';
import Experience from './pages/experience';
import Publications from './pages/publications';
import Projects from './pages/projects';
import { ApolloClient, InMemoryCache, ApolloProvider, useQuery } from '@apollo/client';
import ReactGA from 'react-ga4';
import { GET_PROFILE } from './queries/queries';
import { Profile } from './types/profile';

const client = new ApolloClient({
  uri: import.meta.env.VITE_EXPRESS_SERVER_ADDR,
  cache: new InMemoryCache(),
});

const gaMeasurementId = import.meta.env.VITE_GA_MEASUREMENT_ID;
const gaEnabled = Boolean(gaMeasurementId);
if (gaEnabled) {
  ReactGA.initialize(gaMeasurementId);
} else {
  console.error('Google Analytics measurement ID is not defined in the environment variables.');
}

const SITE_ORIGIN = 'https://mgelsk.com';

const ROUTE_LABELS: Record<string, string> = {
  '/exp': 'Experience',
  '/pub': 'Publications',
  '/proj': 'Projects',
};

function setMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  let tag = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.content = content;
}

const RouteMetaAndAnalytics: React.FC = () => {
  const location = useLocation();
  const { data } = useQuery<{ profile: Profile }>(GET_PROFILE);
  const profile = data?.profile;

  useEffect(() => {
    const name = profile?.name || 'Michael Arkhangelskiy';
    const roleTitle = profile?.title || '';
    const routeLabel = ROUTE_LABELS[location.pathname];

    const pageTitle = routeLabel
      ? `${routeLabel} | ${name}`
      : roleTitle
        ? `${name} | ${roleTitle}`
        : name;

    const bioDetails = (profile?.data || [])
      .map((item) => item.text?.trim())
      .filter(Boolean)
      .join(' · ');

    const baseDescription = [name, roleTitle, bioDetails].filter(Boolean).join(' — ');
    const description = routeLabel
      ? `${routeLabel} of ${baseDescription}`
      : baseDescription || `${name}'s personal portfolio`;

    const normalizedPath =
      location.pathname === '/' ? '/' : location.pathname.replace(/\/+$/, '');
    const isKnownRoute = normalizedPath === '/' || normalizedPath in ROUTE_LABELS;
    const canonicalUrl = `${SITE_ORIGIN}${isKnownRoute ? normalizedPath : '/'}`;

    document.title = pageTitle;

    if (isKnownRoute) {
      let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.appendChild(canonical);
      }
      canonical.href = canonicalUrl;
    }

    setMetaTag('name', 'description', description);
    setMetaTag('name', 'author', name);
    setMetaTag('property', 'og:site_name', name);
    setMetaTag('property', 'og:title', pageTitle);
    setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('name', 'twitter:title', pageTitle);
    setMetaTag('name', 'twitter:description', description);

    if (profile) {
      const sameAs = (profile.socialLinks || [])
        .filter((s) => s.platform !== 'Email' && /^https?:\/\//i.test(s.url))
        .map((s) => s.url);

      const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name,
        url: SITE_ORIGIN,
        ...(roleTitle ? { jobTitle: roleTitle } : {}),
        ...(bioDetails ? { description: bioDetails } : {}),
        ...(sameAs.length ? { sameAs } : {}),
      };

      const ldScript = document.getElementById('person-jsonld');
      if (ldScript) {
        ldScript.textContent = JSON.stringify(jsonLd);
      }
    }

    if (gaEnabled) {
      ReactGA.send({
        hitType: 'pageview',
        page: location.pathname + location.search,
        title: pageTitle,
      });
    }
  }, [location, profile]);

  return null;
};

const App: React.FC = () => {
  return (
    <ApolloProvider client={client}>
      <Router>
        <RouteMetaAndAnalytics />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/exp" element={<Experience />} />
          <Route path="/pub" element={<Publications />} />
          <Route path="/proj" element={<Projects />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </ApolloProvider>
  );
};

export default App;
