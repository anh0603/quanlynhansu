import React, {useEffect, useRef, useState} from 'react';
import '../Personnel.scss';
import {CSVLink} from "react-csv";
import ButtonComponents from "../../../components/ButtonComponents";
import {fetchPersonel, importPersonnel} from "../PersonnelService/PersonnelSevice";
import {toast} from "react-toastify";

const PersonnelTittleComponents = ({personnels = [], onSearch, onAddNewClick, currentPage, initialStatus}) => {
    const fileInputRef = useRef(null);
    const [dataExport, setDataExport] = useState([]);
    const [filteredPersionel, setFilterPersionel] = useState({});
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState({
        pageNo: 1,
        pageSize: 10,
        status: initialStatus,
        keyword: null
    });

    useEffect(() => {
        setStatusFilter(prev => ({
            ...prev,
            pageNo: currentPage
        }));
    }, [currentPage]);

    useEffect(() => {
        fetchPersonel(statusFilter).then(res => {
            setFilterPersionel(res);
        }).catch(error => {
            console.error('Có lỗi xảy ra khi lọc dữ liệu:', error);
        });
    }, [statusFilter]);

    useEffect(() => {
        onSearch(filteredPersionel);
    }, [filteredPersionel]);

    const handleSearch = (event) => {
        event.preventDefault();
        setStatusFilter(prev => ({
            ...prev,
            keyword: searchTerm.trim(),
            pageNo: 1,
        }));
    };

    const handleImportClick = () => {
        if (fileInputRef.current) {
            fileInputRef.current.click();
        }
    };


    // Format the data for CSV export
    const getPersinelExport = (event, done) => {
        if (personnels && personnels.length > 0) {
            const result = [
                ["Mã nhân viên", "Tên nhân viên", "Email", "Trạng thái"]
            ];

            personnels.forEach((item) => {
                result.push([
                    item.employeeCode,
                    item.employeeName,
                    item.email,
                    item.status ? 'Active' : 'Inactive'
                ]);
            });

            setDataExport(result);
            done();
        } else {
            toast.error("Không có dữ liệu để xuất");
        }
    };


    const handleFileChange = async (event) => {
        const [file] = event.target.files;
        event.target.value = '';
        if (!file) return;
        try {
            const count = await importPersonnel(file);
            setFilterPersionel(await fetchPersonel(statusFilter));
            toast.success(`Đã nhập ${count} nhân viên.`);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Không thể nhập danh sách nhân viên.');
        }
    };


    return (
        <div className="personnel-heading">
            <div className="personnel-heading-row">
                <div><h1>Danh sách nhân viên</h1><p>Tìm kiếm và cập nhật hồ sơ nhân sự.</p></div>
                <ButtonComponents className="btn btn-primary" onClick={onAddNewClick}>
                    <i className="bi bi-plus-lg" aria-hidden="true" /> Thêm mới
                </ButtonComponents>
            </div>
            <div className="personnel-toolbar">
                <div className="personnel-filters">
                    <form className="personnel-search" onSubmit={handleSearch}>
                        <input type="search" value={searchTerm} onChange={event => setSearchTerm(event.target.value)}
                            placeholder="Tìm theo tên hoặc mã nhân viên" aria-label="Tìm nhân viên" />
                        <button type="submit" aria-label="Tìm kiếm"><i className="bi bi-search" aria-hidden="true" /></button>
                    </form>
                    <select
                        className="form-select"
                        aria-label="Lọc theo trạng thái"
                        value={statusFilter.status || ''}
                        onChange={(e) => {
                            setStatusFilter((prev) => ({
                                ...prev,
                                status: e.target.value,
                                pageNo: 1,
                            }));
                        }}

                    >
                        <option value="">Mọi trạng thái</option>
                        <option value={1}>Đang hoạt động</option>
                        <option value={0}>Ngừng hoạt động</option>
                    </select>
                </div>
                <div className="personnel-file-actions">
                <ButtonComponents
                    className="btn personnel-secondary"
                    onClick={handleImportClick}
                >
                    <i className="bi bi-upload" aria-hidden="true" /> Nhập CSV
                </ButtonComponents>
                <input
                    type="file"
                    accept=".csv"
                    id="import"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    hidden
                />


                <CSVLink
                    data={dataExport}
                    asyncOnClick={true}
                    onClick={getPersinelExport}
                    filename={"List-personnel.csv"}
                    className="btn personnel-secondary"
                >
                    <i className="bi bi-download" aria-hidden="true" /> Xuất CSV
                </CSVLink>
                </div>
            </div>
        </div>
    );
};

export default PersonnelTittleComponents;
