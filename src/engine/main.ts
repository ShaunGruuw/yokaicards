// Yokai Idle's fonts: M PLUS Rounded 1c for UI and text, Yusei Magic for titles.
import '@fontsource/m-plus-rounded-1c/400.css';
import '@fontsource/m-plus-rounded-1c/500.css';
import '@fontsource/m-plus-rounded-1c/700.css';
import '@fontsource/m-plus-rounded-1c/800.css';
import '@fontsource/yusei-magic/400.css';
import './style.css';
// The game's own CSS, after the engine's so its rules win (see gameStyles in vite.config.ts).
import '@game-styles';
import { game } from '@game';
import { initTheme } from './ui/theme';
import { startApp } from './app';
import { wipeOutdatedSave } from './services/storage';
import { startMusicOnFirstTap } from './audio/music';

wipeOutdatedSave();

initTheme();
startMusicOnFirstTap();
if (game.language) document.documentElement.lang = game.language.current;

const params = new URLSearchParams(location.search);

// ?reset clears the saved collection (dev convenience); drop it from the URL afterwards.
const reset = params.has('reset');
// Old debug link ?gallery → the gallery screen with every card revealed.
const legacyGallery = params.has('gallery');
if (reset || legacyGallery) {
  const hash = legacyGallery ? '#/gallery?all' : location.hash;
  history.replaceState(null, '', `${location.pathname}${hash}`);
}

void startApp(document.getElementById('app')!, { reset });
