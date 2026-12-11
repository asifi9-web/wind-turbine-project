import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { Loading } from './components/ui';
import Layout from './layouts/Layout';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Datasets from './pages/Datasets';
import Preprocessing from './pages/Preprocessing';
import Eda from './pages/Eda';
import Models from './pages/Models';
import Lstm from './pages/Lstm';
import Predict from './pages/Predict';
import Maintenance from './pages/Maintenance';
import Compare from './pages/Compare';
import History from './pages/History';
import Reports from './pages/Reports';
import Profile from './pages/Profile';
import Settings from './pages/Settings';
import './assets/styles.css';

function App() {
  const { user, ready } = useApp();
  if (!ready) return <Loading />;
  if (!user) return <Auth />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="datasets" element={<Datasets />} />
        <Route path="preprocessing" element={<Preprocessing />} />
        <Route path="eda" element={<Eda />} />
        <Route path="models" element={<Models />} />
        <Route path="lstm" element={<Lstm />} />
        <Route path="predict" element={<Predict />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="compare" element={<Compare />} />
        <Route path="history" element={<History />} />
        <Route path="reports" element={<Reports />} />
        <Route path="profile" element={<Profile />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter>,
);
