// reservationApi.js
import axios from "axios";

const API_URL = "/api/Bao_luu";

export const reservationApi = {
  getReservationList() {
    return axios.get(API_URL);
  },

  deleteReservation(id) {
    return axios.delete(`${API_URL}/${id}`);
  },
};
