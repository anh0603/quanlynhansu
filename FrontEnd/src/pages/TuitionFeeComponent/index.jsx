import axios from "axios";
import React, { useCallback, useEffect, useState } from "react";
import { Button, Col, Form, Row, Table } from "react-bootstrap";
import DeleteComponent from "../../components/DeleteItemComponent";
import PagingComponent from "../../components/PagingComponent";
import API from "../../store/Api";
import FormComponentWithValidation from "../../components/FormComponentWithValidation";
import * as Yup from 'yup';
import { BsEye, BsPencil, BsTrash } from 'react-icons/bs';
import "./TuitionFeeComponent.scss";
import { toast, ToastContainer } from "react-toastify";
import Input from "../../components/InputComponents";

const INITIAL_STATE = {
    dataTable: [],
    titleTable: "SubjectComponent",
    classTable: "table table-bordered table-hover",
    modalShow: false,
    modalProps: {
        show: false,
        action: "",
        formFieldsProp: [
            {
                name: "id_hoc_vien",
                type: "select",
                label: "ID Học viên",
                placeholder: "Nhập ID học viên",
                apiUrl: "/api/tuition-students",
                defaultOption: { value: "", label: "Chọn hoc vien" },
                validation: Yup.string().required('Hoc vien là bắt buộc'),
            },
            {
                name: "id_ctdt",
                type: "select",
                label: "ID Chương trình đào tạo",
                placeholder: "Nhập ID chương trình đào tạo",
                apiUrl: "/api/tuition-programs",
                defaultOption: { value: "", label: "Chọn 1 chương trình đào tạo" },
                validation: Yup.string().required('Tên chương trình là bắt buộc '),
            },
            {
                name: "so_tien",
                type: "number",
                label: "Số tiền",
                placeholder: "Nhập số tiền",
                validation: Yup.number()
                    .typeError('Số tiền phải là một số')
                    .required('Số tiền là bắt buộc')
                    .positive('Số tiền phải là một số dương'),
            },
            {
                name: "phuong_thuc_thanh_toan",
                type: "select",
                label: "Phương thức thanh toán",
                placeholder: "Chon phương thức thanh toán",
                apiUrl: "/api/payment-methods",
                defaultOption: { value: "", label: "Chon phương thức thanh toán" },
                validation: Yup.string().required('Phuong thuc thanh toan là bắt buộc '),
            },
            {
                name: "ngay_thanh_toan",
                type: "date",
                label: "Ngày thanh toán",
                placeholder: "Chọn ngày thanh toán",
                validation: Yup.date()
                    .required('Ngày thanh toán là bắt buộc'),
            },
            {
                name: "trang_thai",
                type: "select",
                label: "Trạng thái",
                apiUrl: "/data/status.json",
                defaultOption: { value: "", label: "Chọn trạng thái" },
                validation: Yup.string(),
            },
            {
                name: "ghi_chu",
                type: "text",
                label: "Ghi chú",
                placeholder: "Nhập ghi chú",
                validation: Yup.string(),
            },
        ],
        initialIsEdit: false,
        initialIdCurrent: null,
        api: API.TUITION,
    },
};
const COLUMNS = [
    "STT",                    // Serial number or index
    "ID Học viên",            // ID of the student
    "ID Chương trình đào tạo", // ID of the training program
    "Số tiền",                // Amount of payment
    "Phương thức thanh toán",  // Payment method
    "Ngày thanh toán",        // Payment date
    "Trạng thái",             // Status
    "Ghi chú",                // Notes or comments
    "",                       // Empty column for actions or additional features
];


const TuitionFeeComponent = () => {
    const [state, setState] = useState(INITIAL_STATE);
    const [deleteItemId, setDeleteItemId] = useState(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [actionModal, setActionModal] = useState("CREATE");
    const [initialIdCurrent, setInitialIdCurrent] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);

    const [program, setProgram] = useState("");
    const [status, setStatus] = useState("");
    const [searchTerm, setSearchTerm] = useState("");

    const [statusOptions, setStatusOptions] = useState([]);
    const [programOptions, setProgramOptions] = useState([]);
    const [hocvienOptions, setHocvienOptions] = useState([]);
    const [paymentOptions, setPaymentOptions] = useState([]);
    const [formData, setFormData] = useState({});

    const api = API.TUITION;

    // Fetch data with optional filters
    const fetchData = useCallback(
        async (search = "", page = 1) => {
            try {
                // const { data } = await axios.get(api, {
                //     params: {
                //         page: page,
                //         pageSize: 10,
                //         search,
                //         status,
                //         program,
                //     },
                // });
                const { data } = await axios.get(api, { params: { search, page, limit: 5, status, program } });
                setState(prevState => ({
                    ...prevState,
                    dataTable: data.content,
                }));
                setCurrentPage(data.page);
                setTotalPages(data.totalPages);
            } catch (error) {
                console.error("Error fetching data:", error);
            }
        },
        [api, status, program]
    );

    const handleSearchChange = useCallback((event) => {
        setSearchTerm(event.target.value);
    }, []);

    const handleSearch = useCallback(() => {
        fetchData(searchTerm);
    }, [fetchData, searchTerm]);

    const handleProgramChange = useCallback((event) => {
        setProgram(event.target.value);
    }, []);

    const handleStatusChange = useCallback((event) => {
        setStatus(event.target.value);
    }, []);

    useEffect(() => {
        fetchData(searchTerm, currentPage);
    }, [fetchData, currentPage]); // Search button also loads the first page.

    const handlePageChange = useCallback((pageNumber) => {
        setCurrentPage(pageNumber);
    }, []);

    const fetchOptions = useCallback(async () => {
        try {
            const [statusResponse, programResponse,hocvienResponse, paymentResponse] = await Promise.all([
                axios.get("/data/status.json"),
                axios.get("/api/tuition-programs"),
                axios.get("/api/tuition-students"),
                axios.get("/api/payment-methods")
            ]);
            setStatusOptions(statusResponse.data);
            setProgramOptions(programResponse.data);
            setHocvienOptions(hocvienResponse.data);
            setPaymentOptions(paymentResponse.data);
        } catch (error) {
            console.error("Error fetching options:", error);
        }
    }, []);
    useEffect(() => { fetchOptions(); }, [fetchOptions]);

    // Hàm xử lý xác nhận xóa
    const confirmDelete = (item) => {
        setDeleteItemId(item.id);
        setShowConfirmModal(true);
    };

    const resetForm = () => {
        setActionModal('CREATE');
        setInitialIdCurrent(null);
        setFormData({});
    };

    return (
        <>
            <section className="content-header">
                <div className="container-fluid">
                    <div className="row mb-2">
                        <div className="col-sm-6">
                            <h1>Quản lý học phí</h1>
                        </div>
                        <div className="col-sm-6">
                            <ol className="breadcrumb float-sm-right">
                                <li className="breadcrumb-item active">Home</li>
                                <li className="breadcrumb-item active">Quản lý học phí</li>
                            </ol>
                        </div>
                    </div>
                </div>
            </section>
            <section className="content">
                <div className="container-fluid">
                    <div className="row justify-content-center">
                        <div className="col-md-4">
                            <div className="card">
                                <div className="card-body">
                                    <FormComponentWithValidation
                                        fields={state.modalProps.formFieldsProp}
                                        dataForm={formData}
                                        action={actionModal}
                                        api={api}
                                        idCurrent={initialIdCurrent}
                                        getData={() => fetchData(searchTerm, currentPage)}
                                        onClose={resetForm}
                                        title="Thông tin học phí"
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="col-md-8">
                            <div className="card">
                                <div className="card-body">
                                    <h3 className="text-start mb-4">Danh sách học phí</h3>
                                    <div className="d-flex mb-4">
                                        {/* Bộ lọc */}
                                        <div className="col-md-3 d-flex align-items-center gap-3">
                                            <Form.Select
                                                id="programStatus2"
                                                aria-label="Program"
                                                className="form-select rounded-pill border-secondary flex-fill"
                                                value={program}
                                                onChange={handleProgramChange}
                                            >
                                                <option value="">
                                                    Chọn chương trình học
                                                </option>
                                                {programOptions.map(
                                                    (option) => (
                                                        <option
                                                            key={option.value}
                                                            value={option.id}
                                                        >
                                                            {option.name}
                                                        </option>
                                                    )
                                                )}
                                            </Form.Select>
                                        </div>
                                        <div className="col-md-3 d-flex align-items-center gap-3">
                                            <Form.Select
                                                id="programStatus1"
                                                aria-label="Status"
                                                className="form-select rounded-pill border-secondary flex-fill"
                                                value={status}
                                                onChange={handleStatusChange}
                                            >
                                                <option value="">
                                                    Chọn trạng thái
                                                </option>
                                                {statusOptions.map((option) => (
                                                    <option
                                                        key={option.value}
                                                        value={option.id}
                                                    >
                                                        {option.name}
                                                    </option>
                                                ))}
                                            </Form.Select>
                                        </div>
                                        <div className="col-md-6 d-flex align-items-center gap-3">
                                            <input
                                                type="text"
                                                className="form-control rounded-pill border-secondary flex-fill"
                                                placeholder="Search..."
                                                aria-label="Search input"
                                                value={searchTerm}
                                                onChange={handleSearchChange}
                                                onKeyDown={(event) => {
                                                    if (event.key === 'Enter') {
                                                        event.preventDefault(); // Ngăn chặn hành vi mặc định của phím Enter
                                                        handleSearch(); // Gọi hàm tìm kiếm
                                                    }
                                                }}
                                            />
                                            <Button
                                                variant="outline-secondary"
                                                size="sm"
                                                aria-label="Search"
                                                className="d-flex align-items-center px-3 rounded-pill"
                                                onClick={handleSearch}
                                            >
                                                <i className="bi bi-search"></i>
                                            </Button>
                                        </div>
                                    </div>
                                    <Table className={state.classTable}>
                                        <thead>
                                        <tr>
                                            {COLUMNS.map((col, index) => (
                                                <th key={index}>{col}</th>
                                            ))}
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {state.dataTable.map((item, index) => (
                                            <tr key={item.id}>
                                                <td>{index + 5 * (currentPage - 1) + 1}</td>
                                                <td>
                                                    {hocvienOptions.find(hocvien => String(hocvien.id) === String(item.id_hoc_vien))?.name || 'N/A'}
                                                </td>
                                                <td>
                                                    {programOptions.find(program => String(program.id) === String(item.id_ctdt))?.name || 'N/A'}
                                                </td>
                                                <td>{item.so_tien}</td>
                                                <td>
                                                    {paymentOptions.find(payment => String(payment.id) === String(item.phuong_thuc_thanh_toan))?.name || 'N/A'}
                                                </td>
                                                <td>{item.ngay_thanh_toan ? new Date(item.ngay_thanh_toan).toLocaleDateString() : 'N/A'}</td>
                                                <td >
                                                    {statusOptions.find(option => String(option.id) === String(item.trang_thai))?.name || item.trang_thai}
                                                </td>
                                                <td>{item.ghi_chu || ''}</td>
                                                <td className="d-flex col-2">
                                                    <Button
                                                        variant="light"
                                                        className="me-1"
                                                        onClick={() => {
                                                            setFormData(item)
                                                            setInitialIdCurrent(item.id);
                                                            setActionModal('VIEW')
                                                        }}
                                                    >
                                                        <BsEye />
                                                    </Button>
                                                    <Button
                                                        variant="primary"
                                                        className="me-1"
                                                        onClick={() => {
                                                            setFormData(item)
                                                            setInitialIdCurrent(item.id);
                                                            setActionModal('EDIT')
                                                        }}
                                                    >
                                                        <BsPencil />
                                                    </Button>
                                                    <Button
                                                        variant="danger"
                                                        onClick={() => confirmDelete(item)}
                                                    >
                                                        <BsTrash/>
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                        </tbody>
                                    </Table>
                                    {/* Phân trang */}
                                    <div className="row justify-content-center mt-3">
                                        <div className="col-auto">
                                            <PagingComponent
                                                totalPage={totalPages}
                                                currentPage={currentPage}
                                                onPageChange={handlePageChange}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
            <ToastContainer />
            {/* Modal xác nhận xóa */}
            {/* Modal xác nhận xóa */}
            <DeleteComponent
                show={showConfirmModal}
                onHide={() => setShowConfirmModal(false)}
                onConfirm={() => fetchData()}
                deleteItemID={deleteItemId}
                apiDelete={api}
            />
        </>
    );
};

export default TuitionFeeComponent;


