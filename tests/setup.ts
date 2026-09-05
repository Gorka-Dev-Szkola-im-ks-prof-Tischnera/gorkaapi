import { loadDotenvFile } from '../src/config.js';

process.env.NODE_ENV = 'test';
loadDotenvFile('.env.test');
