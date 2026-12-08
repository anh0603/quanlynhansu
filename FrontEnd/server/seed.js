module.exports = {
  department: [
    { id: 1, departmentId: 1, departmentName: 'Nhân sự', description: 'Quản lý hồ sơ và chế độ', status: true },
    { id: 2, departmentId: 2, departmentName: 'Kỹ thuật', description: 'Phát triển phần mềm', status: true },
  ],
  positions: [
    { id: 1, positionName: 'Chuyên viên nhân sự', departmentId: 1, status: 1 },
    { id: 2, positionName: 'Kỹ sư phần mềm', departmentId: 2, status: 1 },
  ],
  roles: [{ id: 1, roleName: 'Nhân viên', status: 1 }, { id: 2, roleName: 'Quản lý', status: 1 }],
  employees: [
    { id: 1, employeeCode: 'NV00000001', employeeName: 'Nguyễn Minh An', departmentId: 1, positionId: 1, roleId: 1, dateOfBirth: '1998-03-12', gender: 0, email: 'minh.an@example.test', phoneNumber: '0900000001', citizenId: '000000000001', status: true },
    { id: 2, employeeCode: 'NV00000002', employeeName: 'Trần Thu Hà', departmentId: 2, positionId: 2, roleId: 1, dateOfBirth: '1999-08-20', gender: 1, email: 'thu.ha@example.test', phoneNumber: '0900000002', citizenId: '000000000002', status: true },
  ],
  qualifications: [{ id: 1, employeeId: 1, qualificationName: 'Cử nhân quản trị', expiryDate: '2030-12-31', status: 1 }],
  allowances: [{ id: 1, positionId: 2, allowanceCategory: 'Phụ cấp đi lại', allowanceSalary: 500000, status: 1 }],
  contracts: [{ id: 1, contractCode: 'HD00000001', employeeCode: 'NV00000001', contractCategory: 'fulltime', salary: 12000000, dateStart: '2026-01-01', dateEnd: '2027-01-01', status: true }],
  'reward-disciplines': [{ id: 1, rdCode: 'QD00000001', employeeCode: 'NV00000002', category: 'reward', content: 'Hoàn thành tốt công việc', money: 1000000, decisionDate: '2026-01-15', status: true }],
};
