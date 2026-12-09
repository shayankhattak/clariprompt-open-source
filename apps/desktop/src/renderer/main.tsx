import { createRoot } from 'react-dom/client';
import { App } from '@clariprompt/app/ui/App';
import { CameraOverlay } from './CameraOverlay';
import { Overlay } from '@clariprompt/app/ui/Overlay';
import { runSelftest } from './selftest';

const params = new URLSearchParams(location.search);

if (params.has('selftest')) {
  void runSelftest();
} else if (params.get('view') === 'overlay') {
  document.body.classList.add('overlay-body');
  createRoot(document.getElementById('root')!).render(<Overlay />);
} else if (params.get('view') === 'camera') {
  document.body.classList.add('camera-body');
  createRoot(document.getElementById('root')!).render(<CameraOverlay />);
} else {
  createRoot(document.getElementById('root')!).render(<App />);
}
