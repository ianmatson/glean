import '@fontsource-variable/hanken-grotesk/wght.css';
import '@fontsource/gentium/400.css';
import '@fontsource/gentium/500.css';
import '@fontsource/andika/400.css';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { steady } from './lib/steady';

steady();
mount(App, { target: document.getElementById('app')! });
