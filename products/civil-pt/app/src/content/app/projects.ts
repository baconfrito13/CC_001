import type { Locale } from "@/config/site";

/**
 * Copy of the project list, the project page, the upload and the scale of a sheet (US-02,
 * US-03). The quoted PRD strings are exact in pt: «Só são aceites ficheiros PDF até 50 MB e 40
 * páginas.», «O carregamento foi interrompido. Tente de novo.», «Escala não detetada. Escolha a
 * escala para continuar.». `Record<Locale, ProjectsCopy>` makes a missing key a type error.
 */
export interface ProjectsCopy {
  list: {
    metaTitle: string;
    title: string;
    intro: string;
    newTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    create: string;
    creating: string;
    nameRequired: string;
    createError: string;
    tooMany: string;
    empty: string;
    open: string;
    summary: string;
    summaryOneSheet: string;
    summaryNone: string;
    created: string;
  };
  project: {
    back: string;
    notFoundHint: string;
    sheetsTitle: string;
    noSheets: string;
    uploadTitle: string;
    uploadHint: string;
    chooseFile: string;
    uploading: string;
    checking: string;
    rejected: string;
    interrupted: string;
    tooManyUploads: string;
    uploadError: string;
    dismiss: string;
    fileSummary: string;
    fileSummaryOne: string;
    sheet: string;
    thumbnailAlt: string;
    thumbnailLoading: string;
    thumbnailUnavailable: string;
    page: string;
  };
  scale: {
    legend: string;
    current: string;
    detected: string;
    manual: string;
    needsRecalc: string;
    notDetected: string;
    select: string;
    choose: string;
    custom: string;
    customLabel: string;
    customHint: string;
    invalid: string;
    confirm: string;
    saving: string;
    saved: string;
    error: string;
  };
  process: {
    button: string;
    needsScale: string;
    unavailable: string;
    status: {
      uploaded: string;
      queued: string;
      processing: string;
      ready: string;
      failed: string;
      unsupported_raster: string;
      low_diversity: string;
    };
  };
  remove: {
    button: string;
    title: string;
    body: string;
    confirm: string;
    cancel: string;
    deleting: string;
    error: string;
  };
}

const pt: ProjectsCopy = {
  list: {
    metaTitle: "Projetos",
    title: "Projetos",
    intro: "Cada projeto reúne as plantas de um concurso ou de uma obra.",
    newTitle: "Novo projeto",
    nameLabel: "Nome do projeto",
    namePlaceholder: "Rede de águas — Lote 3",
    create: "Criar projeto",
    creating: "A criar…",
    nameRequired: "Dê um nome ao projeto (até 120 caracteres).",
    createError: "Não foi possível criar o projeto. Tente de novo.",
    tooMany: "Demasiados pedidos. Tente de novo dentro de alguns minutos.",
    empty: "Ainda não tem projetos. Crie o primeiro para carregar uma planta.",
    open: "Abrir",
    summary: "{sheets} folhas em {documents} PDF",
    summaryOneSheet: "1 folha em 1 PDF",
    summaryNone: "Sem folhas carregadas",
    created: "Criado em {date}",
  },
  project: {
    back: "Todos os projetos",
    notFoundHint: "Este projeto não existe.",
    sheetsTitle: "Folhas",
    noSheets: "Ainda não carregou nenhuma planta neste projeto.",
    uploadTitle: "Carregar uma planta (PDF)",
    uploadHint:
      "PDF vetorial exportado do CAD, até 50 MB e 40 páginas. O ficheiro vai diretamente para o armazenamento privado.",
    chooseFile: "Escolher ficheiro PDF",
    uploading: "A carregar {name}… {percent}%",
    checking: "A verificar {name} e a preparar as folhas…",
    rejected: "Só são aceites ficheiros PDF até 50 MB e 40 páginas.",
    interrupted: "O carregamento foi interrompido. Tente de novo.",
    tooManyUploads: "Demasiados carregamentos numa hora. Tente de novo mais tarde.",
    uploadError: "Não foi possível carregar o ficheiro. Tente de novo.",
    dismiss: "Fechar aviso",
    fileSummary: "{pages} folhas · {size}",
    fileSummaryOne: "1 folha · {size}",
    sheet: "Folha {n}",
    thumbnailAlt: "Miniatura da folha {n} de {file}",
    thumbnailLoading: "A preparar a miniatura…",
    thumbnailUnavailable: "Sem miniatura",
    page: "Página {n}",
  },
  scale: {
    legend: "Escala da folha {n}",
    current: "Escala: {scale}",
    detected: "detetada",
    manual: "manual",
    needsRecalc: "a recalcular",
    notDetected: "Escala não detetada. Escolha a escala para continuar.",
    select: "Escala",
    choose: "Escolher…",
    custom: "Personalizada…",
    customLabel: "Escala personalizada: 1 para",
    customHint: "Um número inteiro entre 1 e 10000.",
    invalid: "Introduza uma escala entre 1:1 e 1:10000.",
    confirm: "Confirmar escala",
    saving: "A guardar…",
    saved: "Escala {scale} guardada.",
    error: "Não foi possível guardar a escala. Tente de novo.",
  },
  process: {
    button: "Processar",
    needsScale: "Escolha a escala para poder processar.",
    unavailable: "O processamento ainda não está disponível nesta versão.",
    status: {
      uploaded: "Carregada",
      queued: "Em fila",
      processing: "A processar",
      ready: "Processada",
      failed: "Falhou",
      unsupported_raster: "Sem vetores",
      low_diversity: "Pouca diversidade de estilos",
    },
  },
  remove: {
    button: "Apagar projeto",
    title: "Apagar «{name}»?",
    body: "Apaga o projeto, as suas folhas e os ficheiros PDF. Não pode ser desfeito.",
    confirm: "Apagar projeto",
    cancel: "Cancelar",
    deleting: "A apagar…",
    error: "Não foi possível apagar o projeto. Tente de novo.",
  },
};

const en: ProjectsCopy = {
  list: {
    metaTitle: "Projects",
    title: "Projects",
    intro: "Each project holds the drawings of one tender or job.",
    newTitle: "New project",
    nameLabel: "Project name",
    namePlaceholder: "Water network — Lot 3",
    create: "Create project",
    creating: "Creating…",
    nameRequired: "Give the project a name (up to 120 characters).",
    createError: "Could not create the project. Please try again.",
    tooMany: "Too many requests. Try again in a few minutes.",
    empty: "You have no projects yet. Create the first one to upload a drawing.",
    open: "Open",
    summary: "{sheets} sheets in {documents} PDFs",
    summaryOneSheet: "1 sheet in 1 PDF",
    summaryNone: "No sheets uploaded",
    created: "Created on {date}",
  },
  project: {
    back: "All projects",
    notFoundHint: "This project does not exist.",
    sheetsTitle: "Sheets",
    noSheets: "You have not uploaded a drawing to this project yet.",
    uploadTitle: "Upload a drawing (PDF)",
    uploadHint:
      "Vector PDF exported from CAD, up to 50 MB and 40 pages. The file goes straight to private storage.",
    chooseFile: "Choose a PDF file",
    uploading: "Uploading {name}… {percent}%",
    checking: "Checking {name} and preparing the sheets…",
    rejected: "Only PDF files up to 50 MB and 40 pages are accepted.",
    interrupted: "The upload was interrupted. Please try again.",
    tooManyUploads: "Too many uploads in an hour. Try again later.",
    uploadError: "Could not upload the file. Please try again.",
    dismiss: "Dismiss notice",
    fileSummary: "{pages} sheets · {size}",
    fileSummaryOne: "1 sheet · {size}",
    sheet: "Sheet {n}",
    thumbnailAlt: "Thumbnail of sheet {n} of {file}",
    thumbnailLoading: "Preparing the thumbnail…",
    thumbnailUnavailable: "No thumbnail",
    page: "Page {n}",
  },
  scale: {
    legend: "Scale of sheet {n}",
    current: "Scale: {scale}",
    detected: "detected",
    manual: "manual",
    needsRecalc: "recalculating",
    notDetected: "Scale not detected. Choose the scale to continue.",
    select: "Scale",
    choose: "Choose…",
    custom: "Custom…",
    customLabel: "Custom scale: 1 to",
    customHint: "A whole number from 1 to 10000.",
    invalid: "Enter a scale between 1:1 and 1:10000.",
    confirm: "Confirm scale",
    saving: "Saving…",
    saved: "Scale {scale} saved.",
    error: "Could not save the scale. Please try again.",
  },
  process: {
    button: "Process",
    needsScale: "Choose the scale to be able to process.",
    unavailable: "Processing is not available in this version yet.",
    status: {
      uploaded: "Uploaded",
      queued: "Queued",
      processing: "Processing",
      ready: "Processed",
      failed: "Failed",
      unsupported_raster: "No vectors",
      low_diversity: "Low style diversity",
    },
  },
  remove: {
    button: "Delete project",
    title: "Delete “{name}”?",
    body: "This deletes the project, its sheets and the PDF files. It cannot be undone.",
    confirm: "Delete project",
    cancel: "Cancel",
    deleting: "Deleting…",
    error: "Could not delete the project. Please try again.",
  },
};

export const projectsCopy: Record<Locale, ProjectsCopy> = { en, pt };
