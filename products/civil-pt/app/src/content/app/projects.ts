import type { Locale } from "@/config/site";

/**
 * Copy of the project list, the project page, the upload and the scale of a sheet (US-02,
 * US-03) and of the processing of a sheet (US-04, US-08). The quoted PRD strings are exact in pt:
 * «Só são aceites ficheiros PDF até 50 MB e 40 páginas.», «O carregamento foi interrompido. Tente
 * de novo.», «Escala não detetada. Escolha a escala para continuar.», «Esta folha é uma imagem e
 * não tem geometria vetorial. O MVP mede apenas PDF vetorial exportado de CAD.», «Não foi possível
 * processar esta folha. Tente de novo; não foi descontada nenhuma folha.», «Esta folha tem um
 * grupo dominante (95 % dos elementos): os estilos não a separam em itens medíveis.», «Não tem
 * folhas disponíveis. Compre um Passe ou escolha um plano para continuar.», «Atingiu as 5 folhas
 * da avaliação. Escolha um Passe ou um plano para continuar.» e «A conta está suspensa por uma
 * disputa de pagamento. Contacte o apoio.». `Record<Locale, ProjectsCopy>` makes a missing key a
 * type error.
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
    /** The button on a sheet that was processed before: free (US-08 criterion 7). */
    again: string;
    againHint: string;
    /** A sheet given back to its lot is charged again when processed again. */
    againReturnedHint: string;
    needsScale: string;
    sending: string;
    /** "3 groups · 612 elements" under a processed sheet. */
    groups: string;
    groupsOne: string;
    elements: string;
    elementsOne: string;
    recalcHint: string;
    /** The link from a processed sheet to its review (US-05). */
    review: string;
    /** "2 de 3 confirmados" on a processed sheet's card. */
    reviewProgress: string;
    /** The mark of a sheet given back to its lot (US-05 criterion 7). */
    creditReturned: string;
    status: {
      uploaded: string;
      queued: string;
      processing: string;
      ready: string;
      failed: string;
      unsupported_raster: string;
      low_diversity: string;
    };
    /** What a sheet that was not measured tells the person, and why nothing was charged. */
    outcome: {
      raster: string;
      lowDiversity: string;
      failed: string;
    };
    /** Answers to a request that was refused. */
    refused: {
      noBalance: string;
      trialUsedUp: string;
      frozen: string;
      rateLimited: string;
      scaleRequired: string;
      error: string;
      pricing: string;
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
    again: "Processar de novo",
    againHint: "Voltar a processar não gasta mais folhas.",
    againReturnedHint:
      "Esta folha foi devolvida ao saldo: processá-la de novo gasta uma folha.",
    review: "Rever grupos",
    reviewProgress: "{confirmed} de {total} confirmados",
    creditReturned: "Sem grupos válidos",
    needsScale: "Escolha a escala para poder processar.",
    sending: "A enviar…",
    groups: "{n} grupos",
    groupsOne: "1 grupo",
    elements: "{n} elementos",
    elementsOne: "1 elemento",
    recalcHint:
      "A escala mudou: processe de novo para recalcular as quantidades. Não gasta folhas.",
    status: {
      uploaded: "Carregada",
      queued: "Em fila",
      processing: "A processar",
      ready: "Pronta",
      failed: "Falhou",
      unsupported_raster: "Sem vetores",
      low_diversity: "Pouca diversidade de estilos",
    },
    outcome: {
      raster:
        "Esta folha é uma imagem e não tem geometria vetorial. O MVP mede apenas PDF vetorial exportado de CAD.",
      lowDiversity:
        "Esta folha tem um grupo dominante ({percent} % dos elementos): os estilos não a separam em itens medíveis.",
      failed:
        "Não foi possível processar esta folha. Tente de novo; não foi descontada nenhuma folha.",
    },
    refused: {
      noBalance:
        "Não tem folhas disponíveis. Compre um Passe ou escolha um plano para continuar.",
      trialUsedUp:
        "Atingiu as {n} folhas da avaliação. Escolha um Passe ou um plano para continuar.",
      frozen: "A conta está suspensa por uma disputa de pagamento. Contacte o apoio.",
      rateLimited:
        "Demasiados pedidos de processamento numa hora. Tente de novo mais tarde.",
      scaleRequired: "Escolha a escala para poder processar.",
      error: "Não foi possível pedir o processamento. Tente de novo.",
      pricing: "Ver Passes e planos",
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
    again: "Process again",
    againHint: "Processing again does not use more sheets.",
    againReturnedHint:
      "This sheet was given back to your balance: processing it again uses one sheet.",
    review: "Review groups",
    reviewProgress: "{confirmed} of {total} confirmed",
    creditReturned: "No valid groups",
    needsScale: "Choose the scale to be able to process.",
    sending: "Sending…",
    groups: "{n} groups",
    groupsOne: "1 group",
    elements: "{n} elements",
    elementsOne: "1 element",
    recalcHint:
      "The scale changed: process again to recalculate the quantities. It does not use sheets.",
    status: {
      uploaded: "Uploaded",
      queued: "Queued",
      processing: "Processing",
      ready: "Ready",
      failed: "Failed",
      unsupported_raster: "No vectors",
      low_diversity: "Low style diversity",
    },
    outcome: {
      raster:
        "This sheet is an image and has no vector geometry. The MVP only measures vector PDFs exported from CAD.",
      lowDiversity:
        "This sheet has a dominant group ({percent}% of the elements): its styles do not separate it into measurable items.",
      failed: "We could not process this sheet. Try again; no sheet was deducted.",
    },
    refused: {
      noBalance: "You have no sheets available. Buy a Pass or choose a plan to continue.",
      trialUsedUp:
        "You have used the {n} sheets of the trial. Choose a Pass or a plan to continue.",
      frozen: "The account is suspended because of a payment dispute. Contact support.",
      rateLimited: "Too many processing requests in an hour. Try again later.",
      scaleRequired: "Choose the scale to be able to process.",
      error: "Could not request the processing. Please try again.",
      pricing: "See Passes and plans",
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
