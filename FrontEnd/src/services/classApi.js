import axios from "axios";
import API from "../store/Api";

export const classApi = {
  getClassList() {
    return axios.get("/api/classes");
  },
  getStudentByIdClass(id) {
    return axios.get(
      `/api/class-students/${id}`
    );
  },
};
