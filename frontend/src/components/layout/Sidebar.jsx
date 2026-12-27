import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, AlertTriangle, FileText, Settings, Shield, LogOut, Monitor, Activity, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import styles from './Sidebar.module.css';
import BrandLogo from '../common/BrandLogo';

const Sidebar = ({ open = false, onClose }) => {
  const { user, logout } = useAuth();

  const handleLogout = () => {
    onClose?.();
    logout();
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name.substring(0, 2).toUpperCase();
  };

  const close = () => onClose?.();

  return (
    <aside className={`${styles.sidebar} ${open ? styles.open : ''}`} aria-label="Main navigation">
      <div className={styles.brand}>
        <BrandLogo size={32} subtitle="Threat Intelligence Platform" />
        <button type="button" className={styles.closeBtn} onClick={close} aria-label="Close navigation menu">
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <nav className={styles.nav}>
        <div className={styles.sectionTitle}>Intelligence</div>

        <NavLink to="/dashboard" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <LayoutDashboard size={20} aria-hidden="true" />
          <span>Dashboard</span>
        </NavLink>

        <NavLink to="/threats" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <Activity size={20} aria-hidden="true" />
          <span>Threat Queue</span>
        </NavLink>

        <NavLink to="/advisories" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <AlertTriangle size={20} aria-hidden="true" />
          <span>Threat Advisories</span>
        </NavLink>

        <NavLink to="/reports" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <FileText size={20} aria-hidden="true" />
          <span>Reports</span>
        </NavLink>

        <NavLink to="/ioc" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <ShieldAlert size={20} aria-hidden="true" />
          <span>IOC Lookup</span>
        </NavLink>

        <a
          href="/monitor"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.navItem}
          onClick={(e) => {
            e.preventDefault();
            window.open('/monitor', '_blank', 'noopener,noreferrer');
          }}
        >
          <Monitor size={20} aria-hidden="true" />
          <span>SOC Wallboard</span>
        </a>

        <div className={styles.sectionTitle} style={{ marginTop: '2rem' }}>System</div>

        <NavLink to="/settings" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
          <Settings size={20} aria-hidden="true" />
          <span>Settings</span>
        </NavLink>

        {user?.roles?.some(r => String(r).toLowerCase() === 'superadmin' || String(r).toLowerCase() === 'super_admin') && (
          <>
            <div className={styles.sectionTitle} style={{ marginTop: '2rem' }}>Administration</div>
            <NavLink to="/admin" onClick={close} className={({ isActive }) => `${styles.navItem} ${isActive ? styles.active : ''}`}>
              <Shield size={20} aria-hidden="true" />
              <span>Admin Dashboard</span>
            </NavLink>
          </>
        )}
      </nav>

      <div className={styles.footer}>
        <div className={styles.userInfo}>
          <div className={styles.avatar}>
            {getInitials(user?.email)}
          </div>
          <div className={styles.userDetails}>
            <span className={styles.userName}>
              {user?.fullName || user?.userName || user?.email?.split('@')[0] || 'User'}
            </span>
            <span className={styles.userRole} style={{ textTransform: 'capitalize' }}>
              {user?.roles?.map(r => r.replace(/_/g, ' ')).join(', ') || 'Analyst'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className={styles.logoutButton}
          title="Sign Out"
          aria-label="Sign Out"
        >
          <LogOut size={18} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
