import React from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon, LogIn, Globe } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import BrandLogo from '../common/BrandLogo';
import styles from './PublicShell.module.css';

// Minimal chrome for pages that are open to anonymous visitors.
// No sidebar, no analyst navigation — just brand, theme toggle and a way in.
const PublicShell = ({ children }) => {
    const { theme, toggleTheme } = useTheme();

    return (
        <div className={styles.shell}>
            <header className={styles.header}>
                <Link to="/threats" className={styles.brand}>
                    <BrandLogo size={34} />
                </Link>

                <div className={styles.headerRight}>
                    <span className={styles.publicBadge}>
                        <Globe size={12} />
                        Public feed
                    </span>

                    <button className={styles.iconButton} onClick={toggleTheme} aria-label="Toggle Theme">
                        {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
                    </button>

                    <Link to="/login" className={styles.loginButton}>
                        <LogIn size={15} />
                        Sign in
                    </Link>
                </div>
            </header>

            <main className={styles.content}>{children}</main>

            <footer className={styles.footer}>
                <span>OrangeIntel · Open threat intelligence</span>
                <span className={styles.footerLinks}>
                    <Link to="/privacy">Privacy</Link>
                    <span className={styles.footerDot}>&bull;</span>
                    <Link to="/login">Analyst sign in</Link>
                </span>
            </footer>
        </div>
    );
};

export default PublicShell;
