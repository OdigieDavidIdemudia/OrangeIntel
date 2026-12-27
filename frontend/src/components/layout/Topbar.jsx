import React from 'react';
import { Sun, Moon, Menu } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import styles from './Topbar.module.css';

const Topbar = ({ onMenu }) => {
    const { theme, toggleTheme } = useTheme();

    return (
        <header className={styles.topbar}>
            <div className={styles.left}>
                {onMenu && (
                    <button
                        type="button"
                        className={styles.menuButton}
                        onClick={onMenu}
                        aria-label="Open navigation menu"
                        title="Menu"
                    >
                        <Menu size={22} aria-hidden="true" />
                    </button>
                )}
            </div>

            <div className={styles.right}>
                <button className={styles.iconButton} onClick={toggleTheme} aria-label="Toggle Theme" title="Toggle theme">
                    {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
                </button>
            </div>
        </header>
    );
};

export default Topbar;
