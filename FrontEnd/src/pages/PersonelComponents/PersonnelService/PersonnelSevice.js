// Service methods

import axios from 'axios';

const apiEndpoint = '/hr/employees';
const apiFetchPersinel ='/hr/employees/search';
const fetchRole = '/hr/roles/all';
const apiAddPersonel = '/hr/employees/create';

export const fetchRoles = async () => {
    try {
        const response = await axios.get(fetchRole);

        if (response.data.data && Array.isArray(response.data.data)) {
            // Sorting positions based on 'status'; assuming 'true' values are sorted higher
            return response.data.data.sort((a, b) => b.status - a.status);
        } else {
            console.error('Dữ liệu không hợp lệ:', response.data.data);
            return [];
        }
    } catch (error) {
        console.error('Có lỗi xảy ra khi lấy dữ liệu!', error);
        throw error;
    }
};


export const fetchPersonel = async (statusFilter) => {
    try {
        const response = await axios.get(apiFetchPersinel, {
                params: {
                    pageNo: statusFilter.pageNo,
                    pageSize: statusFilter.pageSize,
                    status: statusFilter.status || '',
                    keyword: statusFilter.keyword || ''
                }
            }
        );

        console.log("response: ", response);

        return {
            data: response.data.data.content.sort((a, b) => b.status - a.status),
            currentPage: (response.data.data.number || 0) + 1,
            totalPages: response.data.data.totalPages || 1
        };

    } catch (error) {
        console.error("Có lỗi xảy ra khi lấy dữ liệu!", error);
        throw error;
    }
};

const employeeForm = ({ image, ...employee }) => {
    const form = new FormData();
    form.append('employeeDTO', new Blob([JSON.stringify(employee)], { type: 'application/json' }));
    if (image instanceof File) form.append('file', image);
    return form;
};

export const addPersonnel = async (employee) => {
    const response = await axios.post(apiAddPersonel, employeeForm(employee));
    return response.data.data;
};

export const updatePersonnel = async (employee) => {
    const response = await axios.put(`${apiEndpoint}/${employee.id}`, employeeForm(employee));
    return response.data.data;
};

export const deletePersonnel = async (id) => {
    const response = await axios.put(`${apiEndpoint}/delete/${id}`);
    return response.data.data;
};

export const importPersonnel = async (file) => {
    const form = new FormData();
    form.append('file', file);
    const response = await axios.post(`${apiEndpoint}/upload/excel`, form);
    return response.data.data.imported;
};
