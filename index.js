require('dotenv').config();
const Stripe = require('stripe');
const { createApp, readConfig } = require('./app');
const { memoryStore, githubStore } = require('./store');
const { makeMailer } = require('./mailer');
const { instagramFeed } = require('./instagram');
const { merchRoutes, printfulClient, readMerchConfig } = require('./merch');

const env = process.env;
const config = readConfig(env);
const stripe = Stripe(env.STRIPE_SECRET_KEY);
const mailer = makeMailer(env);
const ordersRepo = env.ORDERS_REPO || 'Joe-Meier/banner-orders';
const store = env.GITHUB_TOKEN
  ? githubStore({ token: env.GITHUB_TOKEN, ordersRepo, siteRepo: env.SITE_REPO || 'Joe-Meier/Joecool', siteBranch: env.SITE_BRANCH || 'main' })
  : memoryStore();

// On a real server, orders kept in memory would be lost and approved ads would never reach the site,
// so checkout stays closed until the server can keep them.
const hosted = Boolean(env.RAILWAY_ENVIRONMENT || env.RENDER);
if (!env.STRIPE_SECRET_KEY) { config.pricePerBlock = 0; console.warn('STRIPE_SECRET_KEY is not set, so checkout is closed.'); }
if (!env.GITHUB_TOKEN) console.warn(`GITHUB_TOKEN is not set, so orders only live in memory and approved ads never reach the site${hosted ? '. Checkout is closed until it is set.' : '.'}`);
if (hosted && !env.GITHUB_TOKEN) config.pricePerBlock = 0;
if (!(config.pricePerBlock > 0)) console.warn('Checkout is closed.');
if (env.STRIPE_SECRET_KEY && !config.webhookSecret) console.warn("STRIPE_WEBHOOK_SECRET is not set, so payments are only picked up by checking Stripe every two minutes.");
if (!config.adminPassword) console.warn('ADMIN_PASSWORD is not set, so the /admin page is locked.');
if (!mailer) console.warn('No email set up (RESEND_API_KEY, or EMAIL_USER and EMAIL_PASS), so sale emails only go to the log.');
if (env.RENDER && !env.RESEND_API_KEY && mailer) console.warn("Render's free plan blocks Gmail's SMTP ports, so sale emails won't send. Set RESEND_API_KEY.");
if (mailer && !config.notifyEmail) console.warn('Set NOTIFY_EMAIL (or EMAIL_USER) so sale emails know where to go.');

// jo's latest Instagram posts: a Behold JSON feed, or a token for Instagram's own API. Neither set means no feed.
const instagram = instagramFeed({ feedUrl: env.INSTAGRAM_FEED_URL, token: env.INSTAGRAM_TOKEN, store });
if (!instagram) console.warn('No Instagram feed (INSTAGRAM_FEED_URL or INSTAGRAM_TOKEN), so the site links to the profile instead.');

// Merch: Printful products sold with Stripe's embedded checkout. Needs PRINTFUL_API_TOKEN and STRIPE_PUBLISHABLE_KEY.
const merchConfig = readMerchConfig(env);
const merch = merchRoutes({
  stripe, merchConfig, stripeReady: Boolean(env.STRIPE_SECRET_KEY),
  printful: merchConfig.token ? printfulClient({ token: merchConfig.token, storeId: merchConfig.storeId }) : null
});
if (!merchConfig.token) console.warn('PRINTFUL_API_TOKEN is not set, so the merch shop is closed.');
else if (!merchConfig.publishableKey) console.warn(!env.STRIPE_PUBLISHABLE_KEY ? 'STRIPE_PUBLISHABLE_KEY is not set, so the merch shop is closed.'
  : /^pk_(test|live)_/.test(env.STRIPE_PUBLISHABLE_KEY) ? "STRIPE_PUBLISHABLE_KEY and STRIPE_SECRET_KEY aren't both test or both live, so the merch shop is closed."
  : "STRIPE_PUBLISHABLE_KEY isn't a publishable key (it should start with pk_), so the merch shop is closed.");
else console.log(`Merch shop open. Printful orders are ${merchConfig.confirm ? 'confirmed straight away' : 'left as drafts'}.`);

const PORT = env.PORT || 3000;
const app = createApp({ stripe, mailer, store, config, instagram, merch });
app.listen(PORT, () => {
  console.log(`🚀 Banner backend running on port ${PORT}. Orders: ${env.GITHUB_TOKEN ? ordersRepo : 'in memory'}. Price: ${config.pricePerBlock > 0 ? config.pricePerBlock : 'closed'}.`);
});
// Checks Stripe for finished checkouts every two minutes, in case a buyer closed the tab before coming back.
if (env.STRIPE_SECRET_KEY) setInterval(() => app.syncPayments(), 2 * 60 * 1000).unref();
