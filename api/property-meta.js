import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import videoMeta from './_video-meta.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// NOTE: VITE_ prefixed env vars are build-time only — use SUPABASE_URL / SUPABASE_SERVICE_KEY in serverless functions.
// The anon key below is the public read-only key (safe to embed).
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://lpqjndfjbenolhneqzec.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY
  || process.env.SUPABASE_ANON_KEY
  || process.env.VITE_SUPABASE_ANON_KEY
  || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxwcWpuZGZqYmVub2xobmVxemVjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjIxODQ2MzgsImV4cCI6MjA3Nzc2MDYzOH0.sbnMYVgcVobQm0ZDnPJBeXHqL0p29SmNVTPsfHM2-aE';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Social media crawler user agents
const CRAWLER_USER_AGENTS = [
  'facebookexternalhit',
  'Facebot',
  'Twitterbot',
  'LinkedInBot',
  'WhatsApp',
  'Slackbot',
  'TelegramBot',
  'Discordbot',
  'SkypeUriPreview',
  'Pinterest',
  'redditbot',
  'Embedly',
  'iMessage',
  // Search engine crawlers must receive listing-specific metadata too.
  'Googlebot',
  'bingbot',
  'DuckDuckBot',
  'Applebot',
  'Baiduspider',
  'YandexBot'
];

function isCrawler(userAgent) {
  if (!userAgent) return false;
  return CRAWLER_USER_AGENTS.some(bot => userAgent.includes(bot));
}

function escapeHtml(text) {
  if (!text) return '';
  return text
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Removes all existing OG / Twitter meta tags and the <title> from the HTML
 * so we can inject clean, property-specific ones without duplicates.
 */
function stripGenericMetaTags(html) {
  // Remove existing <title>...</title>
  html = html.replace(/<title>[^<]*<\/title>/gi, '');
  // Remove all og: meta tags
  html = html.replace(/<meta\s+property="og:[^"]*"[^>]*>/gi, '');
  // Remove all twitter: meta tags (both property= and name= variants)
  html = html.replace(/<meta\s+(?:property|name)="twitter:[^"]*"[^>]*>/gi, '');
  // Remove generic description meta tag (we'll inject the property-specific one)
  html = html.replace(/<meta\s+name="description"[^>]*>/gi, '');
  // Remove the homepage canonical and robots tags (property-specific ones are injected)
  html = html.replace(/<link\s+rel="canonical"[^>]*>/gi, '');
  html = html.replace(/<meta\s+name="robots"[^>]*>/gi, '');
  // Remove fb:app_id (we'll re-add it in the injected block)
  html = html.replace(/<meta\s+property="fb:app_id"[^>]*>/gi, '');
  return html;
}

// The built app shell: bundled with the function (vercel.json includeFiles), else fetched
async function loadIndexHtml(req) {
  try {
    return fs.readFileSync(path.join(__dirname, '..', 'dist', 'index.html'), 'utf-8');
  } catch {
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.usahudhomes.com';
    const res = await fetch(`https://${host}/index.html`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`index.html HTTP ${res.status}`);
    return res.text();
  }
}

export default async function handler(req, res) {
  // /video/:caseNumber watch pages share this function
  if (req.query.video) return videoMeta(req, res);
  const { caseNumber } = req.query;
  const userAgent = req.headers['user-agent'] || '';

  // If not a crawler, serve the regular index.html
  if (!isCrawler(userAgent)) {
    try {
      const html = await loadIndexHtml(req);
      res.setHeader('Content-Type', 'text/html');
      return res.status(200).send(html);
    } catch {
      return res.status(500).send('Error loading page');
    }
  }

  // For crawlers, fetch property data and inject meta tags
  try {
    // Fetch property data from Supabase
    const { data: property, error } = await supabase
      .from('properties')
      .select('*')
      .eq('case_number', caseNumber)
      .single();

    if (error || !property) {
      return res.status(404).send('Property not found');
    }

    // Build meta tag values
    const propertyUrl = `https://www.usahudhomes.com/property/${property.case_number}`;
    const underContract = String(property.status || '').toUpperCase() === 'UNDER CONTRACT';
    const location = [property.city, property.state].filter(Boolean).join(', ');
    const priceStr = property.price ? '$' + Number(property.price).toLocaleString() : 'Price Available';
    const bedsStr  = property.beds  != null ? `${property.beds} bed` + (property.beds !== 1 ? 's' : '') : null;
    const bathsStr = property.baths != null ? `${property.baths} bath` + (property.baths !== 1 ? 's' : '') : null;
    const sqftStr  = property.sq_ft ? `${Number(property.sq_ft).toLocaleString()} sq ft` : null;
    const features = [bedsStr, bathsStr, sqftStr].filter(Boolean).join(' · ');

    // Title: Price — City, State | HUD Home (no street address)
    const propertyTitle = escapeHtml(`${priceStr} — ${location} | HUD Home${underContract ? ' (Under Contract)' : ''}`);

    // Description: features + location + incentives (no street address)
    const propertyDescription = escapeHtml(
      `${features ? features + ' · ' : ''}HUD Home in ${location}. ` +
      `Eligible buyers may qualify for $100-down FHA financing and closing-cost assistance. ` +
      `Contact Lightkeeper Realty at (910) 363-6147.`
    );

    // ── Dynamic OG image URL ──────────────────────────────────────────────────
    // Points to /api/og-image which generates a branded 1200×630 PNG with the
    // property photo, price, city/state, beds/baths, and USAHUDhomes.com branding.
    // v= changes when the listing changes, so social sites refetch a fresh card
    const imageVersion = encodeURIComponent(String(property.updated_at || '').replace(/\D/g, '').slice(0, 14));
    const ogImageUrl = `https://www.usahudhomes.com/api/og-image?caseNumber=${encodeURIComponent(property.case_number)}&v=${imageVersion}`;

    // Give search engines structured listing facts without requiring JavaScript rendering.
    const structuredData = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          '@id': propertyUrl,
          url: propertyUrl,
          name: propertyTitle,
          description: propertyDescription,
          primaryImageOfPage: ogImageUrl,
          isPartOf: {
            '@type': 'WebSite',
            name: 'HUD Home Buyer Agency Network. USAHUDhomes.com',
            url: 'https://www.usahudhomes.com/'
          },
          breadcrumb: {
            '@id': `${propertyUrl}#breadcrumb`
          }
        },
        {
          '@type': 'SingleFamilyResidence',
          name: propertyTitle,
          image: ogImageUrl,
          address: {
            '@type': 'PostalAddress',
            // No street address: shared links leave the login (address is for signed-in buyers)
            addressLocality: property.city || undefined,
            addressRegion: property.state || undefined,
            postalCode: property.zip_code || undefined,
            addressCountry: 'US'
          },
          numberOfBedrooms: property.beds ?? undefined,
          numberOfBathroomsTotal: property.baths ?? undefined,
          floorSize: property.sq_ft ? {
            '@type': 'QuantitativeValue',
            value: Number(property.sq_ft),
            unitCode: 'FTK'
          } : undefined,
          offers: property.price ? {
            '@type': 'Offer',
            url: propertyUrl,
            price: Number(property.price),
            priceCurrency: 'USD',
            availability: property.is_active === false
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock'
          } : undefined
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${propertyUrl}#breadcrumb`,
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: 'HUD Homes',
              item: 'https://www.usahudhomes.com/'
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: location || 'Property',
              item: propertyUrl
            }
          ]
        }
      ]
    }).replace(/</g, '\\u003c');

    // Read and strip the generic meta tags from index.html
    let html = await loadIndexHtml(req);
    html = stripGenericMetaTags(html);

    // Inject property-specific meta tags at the top of <head>
    const metaTags = `
    <title>${propertyTitle} | USAHUDhomes.com</title>
    <meta name="description" content="${propertyDescription}">
    <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
    <link rel="canonical" href="${propertyUrl}">
    <script type="application/ld+json">${structuredData}</script>

    <!-- Open Graph / Facebook -->
    <meta property="og:type" content="website">
    <meta property="og:url" content="${propertyUrl}">
    <meta property="og:site_name" content="HUD Home Buyer Agency Network. USAHUDhomes.com">
    <meta property="og:title" content="${propertyTitle}">
    <meta property="og:description" content="${propertyDescription}">
    <meta property="og:image" content="${ogImageUrl}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:alt" content="${propertyTitle}">
    <meta property="fb:app_id" content="1993076721256699">

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:url" content="${propertyUrl}">
    <meta name="twitter:title" content="${propertyTitle}">
    <meta name="twitter:description" content="${propertyDescription}">
    <meta name="twitter:image" content="${ogImageUrl}">
    <meta name="twitter:image:alt" content="${propertyTitle}">
    `;

    // Inject right after <head>
    html = html.replace('<head>', `<head>\n${metaTags}`);

    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
    res.status(200).send(html);
  } catch (error) {
    console.error('Error fetching property:', error);
    res.status(500).send('Internal server error');
  }
}
