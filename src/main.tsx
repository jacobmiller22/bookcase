import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LocalStorageLibraryRepository,
  requestPersistentStorage,
} from './adapters/storage/LocalStorageLibraryRepository';
import { startPwaAutoUpdate } from './adapters/system/pwaAutoUpdate';
import { DEFAULT_OWNER_ID } from './application/LibraryService';
import { AppProvider } from './composition/AppContext';
import { createAppContainer, type AppContainer } from './composition/createAppContainer';
import { App } from './ui/App';
import { StorageRecoveryScreen } from './ui/components/StorageRecoveryScreen';
import './index.css';

requestPersistentStorage();

if (import.meta.env.PROD) {
  startPwaAutoUpdate();
}

const rootEl = document.getElementById('root')!;
const root = createRoot(rootEl);

function renderApp(container: AppContainer): void {
  root.render(
    <StrictMode>
      <AppProvider container={container}>
        <App />
      </AppProvider>
    </StrictMode>,
  );
}

try {
  const container = createAppContainer();
  renderApp(container);
} catch (error) {
  const repo = new LocalStorageLibraryRepository();
  const rawSnapshot = repo.exportRawStoredSnapshot(DEFAULT_OWNER_ID);
  const errorMessage =
    error instanceof Error
      ? error.message
      : 'Unknown error reading stored library data.';

  root.render(
    <StrictMode>
      <StorageRecoveryScreen
        errorMessage={errorMessage}
        rawSnapshot={rawSnapshot}
        onResetLibrary={() => {
          repo.clearCorruptStorage(DEFAULT_OWNER_ID);
          window.location.reload();
        }}
      />
    </StrictMode>,
  );
}
