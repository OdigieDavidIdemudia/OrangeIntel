import React, { useEffect } from 'react';
import { Outlet, NavLink } from 'react-router-dom';
import { LayoutDashboard, Activity, FileText, ShieldAlert, Settings } from 'lucide-react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import styles from './MainLayout.module.css';

const MOBILE_NAV = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/threats', label: 'Queue', icon: Activity },
    { to: '/reports', label: 'Reports', icon: FileText },
    { to: '/ioc', label: 'IOC Lookup', icon: ShieldAlert },
    { to: '/settings', label: 'Settings', icon: Settings },
];

const MainLayout = ({ children }) => {
    const [navOpen, setNavOpen] = React.useState(false);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') setNavOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <div className={styles.layout}>
            <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
            {navOpen && <div className={styles.overlay} onClick={() => setNavOpen(false)} aria-hidden="true" />}
            <div className={styles.mainContent}>
                <Topbar onMenu={() => setNavOpen(true)} />
                <main className={styles.pageContent}>
                    {children ?? <Outlet />}
                </main>
            </div>
            <nav className={styles.mobileNav} aria-label="Primary">
                {MOBILE_NAV.map(({ to, label, icon: Icon }) => (
                    <NavLink
                        key={to}
                        to={to}
                        className={({ isActive }) => `${styles.mobileNavItem} ${isActive ? styles.mobileNavItemActive : ''}`}
                    >
                        <Icon size={20} aria-hidden="true" />
                        <span>{label}</span>
                    </NavLink>
                ))}
            </nav>
        </div>
    );
};

export default MainLayout;
