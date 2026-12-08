import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { routeSideBar } from '../../route';

const mainLinks = [
    { to: '/', name: 'Tổng quan', icon: 'grid-1x2' },
    { to: '/personnelList', name: 'Nhân viên', icon: 'people' },
    { to: '/departments', name: 'Phòng ban', icon: 'buildings' },
    { to: '/positions', name: 'Chức vụ', icon: 'briefcase' },
    { to: '/contracts', name: 'Hợp đồng', icon: 'file-earmark-text' },
    { to: '/checkins', name: 'Chấm công', icon: 'calendar2-check' },
];

const groups = [
    { name: 'Nghiệp vụ nhân sự', icon: 'folder2-open', route: '/personal' },
    { name: 'Đào tạo', icon: 'mortarboard', route: '/education' },
    { name: 'Học phí', icon: 'wallet2', route: '/sale' },
    { name: 'Công nợ', icon: 'receipt', route: '/liability' },
].map(group => ({
    ...group,
    links: routeSideBar.find(item => item.to === group.route).child
        .filter(item => item.component && !mainLinks.some(link => link.to === item.to))
        .map(item => ({ ...item, name: item.name.replace(/^Quản l[ýí] /, '') })),
}));

const pages = [...mainLinks, ...groups.flatMap(group => group.links.map(link => ({
    ...link, icon: group.icon,
})))];

const normalize = (text) => text.toLocaleLowerCase('vi').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

const LayoutDefault = ({ children }) => {
    const { pathname } = useLocation();
    const [mobileOpen, setMobileOpen] = useState(false);
    const [query, setQuery] = useState('');
    const search = useRef(null);
    const menu = useRef(null);
    const current = pages.find(page => page.to === pathname);
    const matches = pages.filter(page => normalize(page.name).includes(normalize(query.trim())));

    useEffect(() => {
        const onKeyDown = (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setQuery('');
                if (!search.current.open) search.current.showModal();
            }
            if (event.key === 'Escape' && mobileOpen) {
                setMobileOpen(false);
                menu.current.focus();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileOpen]);

    function openSearch() {
        setQuery('');
        search.current.showModal();
    }

    return (
        <div className="workspace-shell">
            <a className="workspace-skip" href="#workspace-main">Đến nội dung</a>
            <button className={`workspace-scrim ${mobileOpen ? 'is-visible' : ''}`} type="button"
                aria-label="Đóng điều hướng" tabIndex={-1} onClick={() => setMobileOpen(false)} />
            <aside className={`workspace-sidebar ${mobileOpen ? 'is-open' : ''}`} id="workspace-navigation">
                <Link className="workspace-brand" to="/" onClick={() => setMobileOpen(false)}>
                    <span className="workspace-brand-mark"><i className="bi bi-intersect" aria-hidden="true" /></span>
                    <span><strong>Nhân sự</strong><small>Không gian quản lý</small></span>
                </Link>
                <nav aria-label="Điều hướng chính" className="workspace-nav">
                    <p className="workspace-nav-label">Không gian làm việc</p>
                    {mainLinks.map(link => (
                        <NavLink end key={link.to} to={link.to} onClick={() => setMobileOpen(false)}>
                            <i className={`bi bi-${link.icon}`} aria-hidden="true" /> {link.name}
                        </NavLink>
                    ))}
                    <p className="workspace-nav-label workspace-nav-label-secondary">Danh mục</p>
                    {groups.map(group => (
                        <details key={`${group.route}-${pathname}`}
                            open={group.links.some(link => link.to === pathname) || undefined}>
                            <summary>
                                <i className={`bi bi-${group.icon}`} aria-hidden="true" /> {group.name}
                                <i className="bi bi-chevron-right workspace-nav-chevron" aria-hidden="true" />
                            </summary>
                            <div className="workspace-subnav">
                                {group.links.map(link => (
                                    <NavLink key={link.to} to={link.to} onClick={() => setMobileOpen(false)}>
                                        {link.name}
                                    </NavLink>
                                ))}
                            </div>
                        </details>
                    ))}
                </nav>
            </aside>
            <div className="workspace-body">
                <header className="workspace-header">
                    <div className="workspace-breadcrumb">
                        <button ref={menu} type="button" className="workspace-menu-button" aria-label="Mở điều hướng"
                            aria-controls="workspace-navigation" aria-expanded={mobileOpen}
                            onClick={() => setMobileOpen(!mobileOpen)}><i className="bi bi-list" aria-hidden="true" /></button>
                        <span className="workspace-breadcrumb-root">Quản trị</span>
                        <i className="bi bi-chevron-right" aria-hidden="true" />
                        <strong>{current?.name || 'Không gian làm việc'}</strong>
                    </div>
                    <button type="button" className="workspace-search-trigger" onClick={openSearch} aria-label="Tìm chức năng">
                        <i className="bi bi-search" aria-hidden="true" /><span>Tìm chức năng</span><kbd>Ctrl K</kbd>
                    </button>
                </header>
                <main id="workspace-main" className={`content-wrapper workspace-content ${pathname === '/' ? 'workspace-home' : ''}`}>
                    {process.env.REACT_APP_HR_DEMO === '1' && (
                        <p className="workspace-demo-note"><i className="bi bi-info-circle" aria-hidden="true" /> Bản demo giao diện · Dữ liệu mẫu, chỉ xem</p>
                    )}
                    {children}
                </main>
            </div>
            <dialog ref={search} className="workspace-search" aria-label="Tìm chức năng">
                <div className="workspace-search-input">
                    <i className="bi bi-search" aria-hidden="true" />
                    <input type="search" autoFocus aria-label="Tìm theo tên chức năng" placeholder="Nhập tên chức năng…"
                        value={query} onChange={event => setQuery(event.target.value)} />
                    <button type="button" aria-label="Đóng tìm kiếm" onClick={() => search.current.close()}>
                        <i className="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </div>
                <ul>
                    {matches.map(item => <li key={item.to}><Link to={item.to} onClick={() => {
                        search.current.close();
                        setMobileOpen(false);
                    }}><i className={`bi bi-${item.icon}`} aria-hidden="true" />{item.name}
                        <i className="bi bi-arrow-up-right" aria-hidden="true" /></Link></li>)}
                    {!matches.length && <li className="workspace-search-empty">Không tìm thấy chức năng.</li>}
                </ul>
            </dialog>
        </div>
    );
};

export default LayoutDefault;
