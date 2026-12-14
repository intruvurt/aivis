import { afterEach, describe, expect, it } from 'vitest';
import { getPythonEngineConfig, withRailwayInternalPort } from '../config/pythonEngine.js';

const saved = { url: process.env.PYTHON_SERVICE_URL, port: process.env.PYTHON_SERVICE_PORT };
afterEach(() => {
  if (saved.url === undefined) delete process.env.PYTHON_SERVICE_URL; else process.env.PYTHON_SERVICE_URL = saved.url;
  if (saved.port === undefined) delete process.env.PYTHON_SERVICE_PORT; else process.env.PYTHON_SERVICE_PORT = saved.port;
});

describe('python service URL', () => {
  it('adds :3002 to a Railway internal host with no port', () => {
    process.env.PYTHON_SERVICE_URL = 'python-citation-service.railway.internal';
    expect(getPythonEngineConfig().baseUrl).toBe('http://python-citation-service.railway.internal:3002');
  });
  it('keeps an explicit port and leaves other hosts alone', () => {
    expect(withRailwayInternalPort('http://svc.railway.internal:8000')).toBe('http://svc.railway.internal:8000');
    expect(withRailwayInternalPort('https://py.example.com')).toBe('https://py.example.com');
  });
});
