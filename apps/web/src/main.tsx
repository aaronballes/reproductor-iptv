import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startInstall } from './instalar';
import { iniciarAtras, nativo } from './nativo';
import './styles.css';

startInstall();
if (nativo) iniciarAtras();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
