// src/store/Api.jsx

const BASE_URL = "/api";
// Common API endpoints
const API = {
  SUBJECT: `${BASE_URL}/subject`,
  COURSE: `${BASE_URL}/khoa_hoc`,
  SCHEDULE: `${BASE_URL}/lich_hoc`,

  CLASS: `${BASE_URL}/class`,
  TRAINNING_PROGRAM: `${BASE_URL}/trainin_program`,
  TUITION: `${BASE_URL}/tuitiofee`,
  RESER: `${BASE_URL}/Bao_luu`,

  // Add other API endpoints here if needed
};

export default API;
