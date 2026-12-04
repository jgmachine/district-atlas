import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { applyTheme } from '@/features/themes/applyTheme';
import { getTheme } from '@/features/themes/themes';
import { useAtlas } from '@/app/store';
import '@/styles/app.css';

// Paint with the saved theme before React mounts, so there is no flash of the default.
applyTheme(getTheme(useAtlas.getState().themeId));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
