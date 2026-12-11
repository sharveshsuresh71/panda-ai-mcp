import { useEffect, useState } from 'react';
import { Workspace } from './pages/Workspace';
import { MCPCenter } from './pages/MCPCenter';
import { Petals } from './components/Petals';

export default function App() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    // Fade the UI in once the first frame has painted (mirrors the brief's .on state).
    const t = window.setTimeout(() => document.body.classList.add('ready'), 150);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.clearTimeout(t);
    };
  }, []);
  const onMcp = hash.startsWith('#/mcp');
  return (
    <>
      <Petals />
      <div className="app">
        <header className="topbar">
          <a className="logo" href="#/" aria-label="PANDA AI home">PANDA AI</a>
          <nav aria-label="Main">
            <a href="#/" className={!onMcp ? 'active' : ''}>Workspace</a>
            <a href="#/mcp" className={onMcp ? 'active' : ''}>MCP Center</a>
            <a className="pill" href="#start">Start a game</a>
          </nav>
        </header>
        <main>{onMcp ? <MCPCenter /> : <Workspace />}</main>
        <footer className="footer">
          Generates Godot 4 projects. Projects are structurally verified, not opened in Godot.
        </footer>
      </div>
    </>
  );
}
