import '@fontsource-variable/figtree/wght.css';
import '@fontsource/andika/400.css';
import '@fontsource/andika/700.css';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
