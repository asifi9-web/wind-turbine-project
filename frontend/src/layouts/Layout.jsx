import {
  Activity, BarChart3, BrainCircuit, Database, FileDown, GitCompare, History, LayoutDashboard, LogOut, Menu, Moon,
  Settings, SlidersHorizontal, Sun, User, Wind, Wrench, Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';

const NAV = [
  ['/', 'Dashboard', LayoutDashboard], ['/datasets', 'Datasets', Database], ['/preprocessing', 'Preprocessing', SlidersHorizontal],
  ['/eda', 'Exploratory analysis', BarChart3], ['/models', 'ML models', Activity], ['/lstm', 'LSTM / RNN', BrainCircuit],
  ['/predict', 'Prediction', Zap], ['/maintenance', 'Maintenance', Wrench], ['/compare', 'Model comparison', GitCompare],
  ['/history', 'Prediction history', History], ['/reports', 'Reports', FileDown], ['/profile', 'Profile', User],
  ['/settings', 'Settings', Settings],
];

export default function Layout() {
  const { user, logout, theme, setTheme, datasets, datasetId, setDatasetId } = useApp();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="shell">
      <aside className={open ? 'open' : ''}>
        <div className="brand"><Wind size={22} /><span>Wind Turbine<br /><small>Analysis &amp; Forecasting</small></span></div>
        <nav>{NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} end><Icon size={17} />{label}</NavLink>)}</nav>
      </aside>
      {open && <div className="backdrop" onClick={() => setOpen(false)} />}
      <div className="main">
        <div className="topbar">
          <button className="icon menu" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <select aria-label="Active dataset" value={datasetId} onChange={(e) => setDatasetId(e.target.value)} disabled={!datasets.length}>
            {!datasets.length && <option value="">No dataset</option>}
            {datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <span className="spacer" />
          <button className="icon" aria-label="Switch colour theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <span className="who">{user.name}</span>
          <button className="icon" aria-label="Sign out" onClick={logout}><LogOut size={18} /></button>
        </div>
        <main key={datasetId}><Outlet /></main>
      </div>
    </div>
  );
}
