
import API from '../store/Api';
import axios from './customize-axios';
const fetchAllTrainingPrograms = (page) => {
    return axios.get(`${API.TRAINNING_PROGRAM}?page=${page}&limit=5`);
};
const createProgram = (programName, courseName, fee, timeTrainning) => {
    return axios.post(`${API.TRAINNING_PROGRAM}`, { programName, courseName, fee, timeTrainning })
}
const updateProgram = (id, programName, courseName, fee, timeTrainning, status) => {
    return axios.put(`${API.TRAINNING_PROGRAM}/${id}`, { programName, courseName, fee, timeTrainning, status })
}
const deleteProgram = (id) => {
    return axios.delete(`${API.TRAINNING_PROGRAM}/${id}`)
}
const fetchSubjectsByProgramId = (page, id) => {
    return axios.get(API.SUBJECT, { params: { page, limit: 5, training_program_id: id } })


}
const fetchClassesByProgramId = (page, id) => {
    return axios.get("/api/classes", { params: { page, limit: 5, training_program_id: id } })


}

export { fetchAllTrainingPrograms, createProgram, updateProgram, deleteProgram, fetchSubjectsByProgramId, fetchClassesByProgramId };
