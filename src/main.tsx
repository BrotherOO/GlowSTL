import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';

// Free Open-Source Fonts (SIL OFL / Apache 2.0) for Live Font Previews (20 total)
import '@fontsource/fredoka/700.css';
import '@fontsource/archivo-black/400.css';
import '@fontsource/bangers/400.css';
import '@fontsource/luckiest-guy/400.css';
import '@fontsource/lilita-one/400.css';
import '@fontsource/titan-one/400.css';
import '@fontsource/bubblegum-sans/400.css';
import '@fontsource/chewy/400.css';
import '@fontsource/boogaloo/400.css';
import '@fontsource/pacifico/400.css';
import '@fontsource/lobster/400.css';
import '@fontsource/oleo-script/700.css';
import '@fontsource/permanent-marker/400.css';
import '@fontsource/anton/400.css';
import '@fontsource/alfa-slab-one/400.css';
import '@fontsource/carter-one/400.css';
import '@fontsource/righteous/400.css';
import '@fontsource/russo-one/400.css';
import '@fontsource/black-ops-one/400.css';
import '@fontsource/bungee/400.css';

import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Analytics mode={import.meta.env.PROD ? 'production' : 'development'} />
  </StrictMode>
);
