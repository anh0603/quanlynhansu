import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Link } from 'react-router-dom';

const number = new Intl.NumberFormat('vi-VN');
const date = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});

const quickLinks = [
    { to: '/personnelList', icon: 'person-vcard', name: 'Hồ sơ nhân viên', detail: 'Xem, tìm kiếm và cập nhật hồ sơ', tone: 'jade' },
    { to: '/checkins', icon: 'calendar2-check', name: 'Chấm công', detail: 'Theo dõi giờ làm việc', tone: 'mint' },
    { to: '/timeOff', icon: 'calendar2-week', name: 'Nghỉ phép', detail: 'Quản lý các kỳ nghỉ', tone: 'amber' },
];

async function loadOverview({ signal }) {
    const [employees, departments, contracts] = await Promise.all([
        axios.get('/hr/employees/all', { signal }),
        axios.get('/hr/department/getAllDepartment', { signal }),
        axios.get('/hr/contracts', { params: { size: 1 }, signal }),
    ]);
    return {
        employees: employees.data.data,
        departments: departments.data.data,
        contracts: contracts.data.data.totalElements,
    };
}

function IconTile({ icon, tone }) {
    return <span className={`overview-icon overview-icon--${tone}`}><i className={`bi bi-${icon}`} aria-hidden="true" /></span>;
}

function initials(name) {
    return (name || '').trim().split(/\s+/).slice(-2)
        .map((word) => word.charAt(0).toUpperCase()).join('');
}

export default function UserComponent() {
    const { data, isLoading, isError, refetch } = useQuery({
        queryKey: ['hr-overview'],
        queryFn: loadOverview,
        retry: 1,
    });
    const employees = data?.employees ?? [];
    const departmentCounts = new Map();
    employees.forEach(employee => {
        const department = employee.departmentName || 'Chưa phân phòng ban';
        departmentCounts.set(department, (departmentCounts.get(department) || 0) + 1);
    });
    const distribution = [...departmentCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
    const activeCount = employees.filter(employee => employee.status).length;
    const metrics = [
        { label: 'Tổng nhân viên', value: employees.length, icon: 'people', tone: 'jade', to: '/personnelList', detail: 'Hồ sơ trong hệ thống' },
        { label: 'Đang hoạt động', value: activeCount, icon: 'person-check', tone: 'mint', to: '/personnelList?status=1', detail: 'Nhân viên có hồ sơ hoạt động' },
        { label: 'Phòng ban', value: data?.departments.length, icon: 'buildings', tone: 'blue', to: '/departments', detail: 'Đơn vị trong tổ chức' },
        { label: 'Hợp đồng', value: data?.contracts, icon: 'file-earmark-text', tone: 'amber', to: '/contracts', detail: 'Hồ sơ hợp đồng đã lưu' },
    ];
    const recent = [...employees].sort((a, b) => b.id - a.id).slice(0, 5);

    return (
        <div className="overview">
            <section className="overview-hero" aria-labelledby="overview-heading">
                <div className="overview-hero-copy">
                    <p className="overview-date"><i className="bi bi-calendar3" aria-hidden="true" /> {date.format(new Date())}</p>
                    <h1 id="overview-heading">Tổng quan nhân sự</h1>
                    <p>Theo dõi đội ngũ, cơ cấu phòng ban và hồ sơ hợp đồng.</p>
                </div>
                <Link className="overview-primary" to="/personnelList?new=1"><i className="bi bi-plus-lg" aria-hidden="true" /> Thêm nhân viên</Link>
            </section>

            {isError && <div className="overview-error" role="alert">
                <span><i className="bi bi-exclamation-circle" aria-hidden="true" /> Không tải được dữ liệu tổng quan.</span>
                <button type="button" onClick={() => refetch()}>Thử lại</button>
            </div>}

            <section className="overview-metrics" aria-label="Chỉ số nhân sự" aria-busy={isLoading}>
                {metrics.map(metric => (
                    <Link className="overview-metric" to={metric.to} key={metric.label}>
                        <div className="overview-metric-top">
                            <IconTile icon={metric.icon} tone={metric.tone} />
                            <i className="bi bi-arrow-up-right overview-link-arrow" aria-hidden="true" />
                        </div>
                        <span className="overview-metric-label">{metric.label}</span>
                        <strong className="overview-metric-number">{data ? number.format(metric.value) : '—'}</strong>
                        <span className="overview-metric-detail">{metric.detail}</span>
                    </Link>
                ))}
            </section>

            <div className="overview-grid">
                <section className="overview-panel" aria-labelledby="distribution-heading">
                    <div className="overview-panel-header">
                        <div><h2 id="distribution-heading">Cơ cấu nhân sự</h2><p>Số nhân viên theo phòng ban</p></div>
                        <Link className="overview-text-link" to="/departments">Phòng ban <i className="bi bi-arrow-right" aria-hidden="true" /></Link>
                    </div>
                    {distribution.length ? <ul className="overview-bars">
                        {distribution.map(([name, count], index) => (
                            <li key={name}>
                                <div><span>{name}</span><strong>{number.format(count)} <span>nhân viên</span></strong></div>
                                <div className="overview-bar-track" aria-hidden="true">
                                    <div className={`overview-bar-fill overview-bar-fill--${index % 4}`}
                                        style={{ width: `${(count / employees.length) * 100}%` }} />
                                </div>
                            </li>
                        ))}
                    </ul> : <p className="overview-empty">{isLoading ? 'Đang tải dữ liệu…' : isError ? 'Dữ liệu chưa khả dụng.' : 'Chưa có nhân viên để thống kê.'}</p>}
                </section>
                <section className="overview-panel" aria-labelledby="shortcuts-heading">
                    <div className="overview-panel-header">
                        <div><h2 id="shortcuts-heading">Truy cập nhanh</h2><p>Các tác vụ nhân sự thường dùng</p></div>
                    </div>
                    <ul className="overview-shortcuts">
                        {quickLinks.map(item => (
                            <li key={item.to}><Link to={item.to}>
                                <IconTile icon={item.icon} tone={item.tone} />
                                <span><strong>{item.name}</strong><small>{item.detail}</small></span>
                                <i className="bi bi-chevron-right overview-link-arrow" aria-hidden="true" />
                            </Link></li>
                        ))}
                    </ul>
                </section>
            </div>

            <section className="overview-panel overview-recent" aria-labelledby="recent-heading">
                <div className="overview-panel-header">
                    <div><h2 id="recent-heading">Nhân viên mới nhất</h2><p>Các hồ sơ được thêm gần đây</p></div>
                    <Link className="overview-text-link" to="/personnelList">Xem danh sách <i className="bi bi-arrow-right" aria-hidden="true" /></Link>
                </div>
                {recent.length ? <div className="overview-table-scroll"><table className="overview-table">
                    <thead><tr><th scope="col">Họ và tên</th><th scope="col">Phòng ban</th><th scope="col">Chức vụ</th><th scope="col">Trạng thái</th></tr></thead>
                    <tbody>{recent.map((employee, index) => (
                        <tr key={employee.id}>
                            <td><div className="overview-person">
                                <span className={`overview-avatar overview-avatar--${index % 3}`} aria-hidden="true">{initials(employee.employeeName)}</span>
                                <span><strong>{employee.employeeName}</strong><small>{employee.employeeCode}</small></span>
                            </div></td>
                            <td>{employee.departmentName || '—'}</td>
                            <td>{employee.positionName || '—'}</td>
                            <td><span className={`overview-status ${employee.status ? 'overview-status--active' : ''}`}>
                                {employee.status ? 'Đang hoạt động' : 'Ngừng hoạt động'}
                            </span></td>
                        </tr>
                    ))}</tbody>
                </table></div> : <p className="overview-empty">{isLoading ? 'Đang tải dữ liệu…' : isError ? 'Dữ liệu chưa khả dụng.' : 'Chưa có hồ sơ nhân viên.'}</p>}
            </section>
        </div>
    );
}
