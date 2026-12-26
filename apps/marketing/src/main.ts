import '@fontsource-variable/figtree/wght.css';
import '@fontsource/andika/400.css';
import '@fontsource/andika/700.css';
import './site.css';
import { hydrate, mount } from 'svelte';
import Site from './Site.svelte';

const target = document.getElementById('app')!;
// The build writes the page into index.html; the dev server doesn't.
if (target.firstElementChild) hydrate(Site, { target });
else mount(Site, { target });
