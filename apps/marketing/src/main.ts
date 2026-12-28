import '@fontsource-variable/hanken-grotesk/wght.css';
import '@fontsource/gentium/latin-400.css';
import './site.css';
import { hydrate, mount } from 'svelte';
import Site from './Site.svelte';
import { startTelemetry } from '../../../packages/telemetry/browser';

startTelemetry('marketing');
const target = document.getElementById('app')!;
// The build writes the page into index.html; the dev server doesn't.
if (target.firstElementChild) hydrate(Site, { target });
else mount(Site, { target });
