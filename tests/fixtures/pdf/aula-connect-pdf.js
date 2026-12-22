// Stands in for the library that draws PDFs, telling what it was asked for.
export const GlobalWorkerOptions = { workerSrc: "" };

export const getDocument = (asked) => ({ asked, worker: GlobalWorkerOptions.workerSrc });
