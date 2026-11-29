import type { Locale } from "@/config/site";
import type { LineStatus } from "@/lib/map/quantities";

/**
 * Copy of the quantity map (US-06): the page where confirmed groups are put into articles and
 * chapters, and the Excel file it exports. The quoted PRD strings are exact in pt: «Atribua
 * pelo menos uma medição a um artigo.», «Falta a designação em {n} artigos.» and the sheet names
 * «Mapa de Quantidades» and «Rasto». `Record<Locale, MapCopy>` makes a missing key a type error
 * and tests/unit/content-app.test.ts compares keys and placeholders.
 */

/** The words of the .xlsx file (sheet names, headers, labels), in the language of the page. */
export interface WorkbookCopy {
  mapSheet: string;
  traceSheet: string;
  map: {
    article: string;
    title: string;
    unit: string;
    quantity: string;
    chapterTotal: string;
  };
  trace: {
    article: string;
    sheet: string;
    group: string;
    quantity: string;
    state: string;
  };
  /** "{file} · folha {page}": the sheet a group comes from. */
  sheetLabel: string;
  groupLabel: string;
  units: { m: string; m2: string; m3: string };
  states: Record<LineStatus, string>;
}

export interface MapCopy {
  metaTitle: string;
  /** The link to the map from the project and the review pages. */
  link: string;
  back: string;
  title: string;
  projectLine: string;
  intro: string;
  units: { m: string; m2: string; m3: string };
  unitNames: { m: string; m2: string; m3: string };
  export: {
    title: string;
    button: string;
    preparing: string;
    done: string;
    blockedTitle: string;
    nothingAssigned: string;
    missingTitles: string;
    missingTitlesOne: string;
    staleSheets: string;
    staleSheetsOne: string;
    ready: string;
    errors: { rateLimited: string; blocked: string; generic: string };
  };
  structure: {
    title: string;
    empty: string;
    newChapter: { label: string; placeholder: string; add: string };
    chapter: {
      codeLabel: string;
      titleLabel: string;
      save: string;
      remove: string;
      noArticles: string;
      total: string;
      noTotal: string;
    };
    article: {
      codeLabel: string;
      titleLabel: string;
      titlePlaceholder: string;
      unitLabel: string;
      thicknessLabel: string;
      thicknessHint: string;
      save: string;
      remove: string;
      add: string;
      missingTitle: string;
      quantity: string;
      counted: string;
      countedOne: string;
      noneCounted: string;
      uncounted: string;
      uncountedOne: string;
    };
    heading: string;
    articleHeading: string;
    fields: { code: string; title: string; unit: string; thickness: string };
    actions: { save: string; remove: string; addArticle: string };
    saved: string;
    created: string;
    removed: string;
    remove: {
      chapterTitle: string;
      articleTitle: string;
      chapterBody: string;
      articleBody: string;
      confirm: string;
      cancel: string;
      removing: string;
    };
  };
  measurements: {
    title: string;
    intro: string;
    empty: string;
    emptyLink: string;
    tableLabel: string;
    caption: string;
    columns: { measurement: string; quantity: string; state: string; article: string };
    sheetLabel: string;
    groupLabel: string;
    area: string;
    perimeter: string;
    length: string;
    states: { pending: string; confirmed: string; rejected: string };
    lineStates: Record<LineStatus, string>;
    recalc: string;
    selectLabel: string;
    selectNone: string;
    selectNoTitle: string;
    needsConfirmation: string;
    onlyAreas: string;
    viewSheet: string;
    assigned: string;
    unassigned: string;
  };
  errors: {
    generic: string;
    rateLimited: string;
    notFound: string;
    notConfirmed: string;
    incompatibleUnit: string;
    incompatibleGroups: string;
    tooMany: string;
    chapterTitle: string;
    thickness: string;
  };
  workbook: WorkbookCopy;
}

const pt: MapCopy = {
  metaTitle: "Mapa de quantidades",
  link: "Mapa de quantidades",
  back: "Voltar ao projeto",
  title: "Mapa de quantidades",
  projectLine: "Projeto: {name}",
  intro:
    "Organize as medições confirmadas em capítulos e artigos e exporte o mapa para Excel. A folha «Rasto» do ficheiro leva cada quantidade de volta à folha e ao grupo de onde veio.",
  units: { m: "m", m2: "m²", m3: "m³" },
  unitNames: { m: "m (comprimento)", m2: "m² (área)", m3: "m³ (volume)" },
  export: {
    title: "Exportar",
    button: "Exportar para Excel",
    preparing: "A preparar o ficheiro…",
    done: "Ficheiro «{name}» descarregado.",
    blockedTitle: "Ainda não é possível exportar:",
    nothingAssigned: "Atribua pelo menos uma medição a um artigo.",
    missingTitles: "Falta a designação em {n} artigos.",
    missingTitlesOne: "Falta a designação em 1 artigo.",
    staleSheets:
      "{n} folhas com medições no mapa mudaram de escala depois de medidas. Processe-as de novo para recalcular.",
    staleSheetsOne:
      "1 folha com medições no mapa mudou de escala depois de medida. Processe-a de novo para recalcular.",
    ready: "Pronto a exportar. Artigos: {articles} · Capítulos: {chapters}.",
    errors: {
      rateLimited: "Exportou demasiadas vezes. Tente de novo dentro de alguns minutos.",
      blocked: "O mapa mudou entretanto. Reveja as indicações acima e tente de novo.",
      generic: "Não foi possível exportar o mapa. Tente de novo.",
    },
  },
  structure: {
    title: "Estrutura do mapa",
    empty: "Ainda não há capítulos. Crie o primeiro para começar o mapa.",
    newChapter: {
      label: "Título do novo capítulo",
      placeholder: "Ex.: Pavimentos",
      add: "Adicionar capítulo",
    },
    chapter: {
      codeLabel: "Código do capítulo {code}",
      titleLabel: "Título do capítulo {code}",
      save: "Guardar capítulo {code}",
      remove: "Apagar capítulo {code}",
      noArticles: "Este capítulo ainda não tem artigos.",
      total: "Total do capítulo",
      noTotal: "Sem quantidades",
    },
    article: {
      codeLabel: "Código do artigo {code}",
      titleLabel: "Designação do artigo {code}",
      titlePlaceholder: "Designação",
      unitLabel: "Unidade do artigo {code}",
      thicknessLabel: "Espessura do artigo {code} (m)",
      thicknessHint: "Espessura em metros, por exemplo 0,05.",
      save: "Guardar artigo {code}",
      remove: "Apagar artigo {code}",
      add: "Novo artigo no capítulo {code}",
      missingTitle: "Falta a designação",
      quantity: "Quantidade: {value} {unit}",
      counted: "{n} medições contam",
      countedOne: "1 medição conta",
      noneCounted: "Sem medições a contar",
      uncounted: "{n} medições atribuídas não contam",
      uncountedOne: "1 medição atribuída não conta",
    },
    heading: "Capítulo",
    articleHeading: "Artigos",
    fields: {
      code: "Código",
      title: "Designação",
      unit: "Unidade",
      thickness: "Espessura (m)",
    },
    actions: { save: "Guardar", remove: "Apagar", addArticle: "Novo artigo" },
    saved: "Guardado.",
    created: "Criado.",
    removed: "Apagado.",
    remove: {
      chapterTitle: "Apagar o capítulo {code}?",
      articleTitle: "Apagar o artigo {code}?",
      chapterBody:
        "O capítulo e os seus artigos desaparecem do mapa. As medições atribuídas ficam livres: os grupos e a revisão não se perdem.",
      articleBody:
        "O artigo desaparece do mapa. As medições atribuídas ficam livres: os grupos e a revisão não se perdem.",
      confirm: "Apagar",
      cancel: "Cancelar",
      removing: "A apagar…",
    },
  },
  measurements: {
    title: "Medições",
    intro:
      "Cada grupo confirmado de uma folha processada pode ir para um artigo. Um grupo só está num artigo de cada vez: ao escolher outro, passa para esse. Só os grupos confirmados entram nas quantidades.",
    empty:
      "Ainda não há folhas processadas neste projeto. Processe e reveja uma folha para ter medições para atribuir.",
    emptyLink: "Ir para as folhas do projeto",
    tableLabel: "Tabela de medições",
    caption:
      "Grupos das folhas processadas do projeto. Escolha o artigo de cada grupo confirmado.",
    columns: {
      measurement: "Medição",
      quantity: "Quantidade",
      state: "Estado",
      article: "Artigo",
    },
    sheetLabel: "{file} · folha {page}",
    groupLabel: "Grupo {n}",
    area: "{value} m²",
    perimeter: "perímetro {value} m",
    length: "{value} m",
    states: { pending: "Por rever", confirmed: "Confirmado", rejected: "Rejeitado" },
    lineStates: {
      counts: "Confirmado",
      pending: "Por confirmar (não conta)",
      rejected: "Rejeitado (não conta)",
      incompatible: "Unidade incompatível (não conta)",
      no_thickness: "Falta a espessura (não conta)",
      no_measure: "Sem esta medida (não conta)",
    },
    recalc: "A recalcular: a escala mudou depois do processamento",
    selectLabel: "Artigo de {name}",
    selectNone: "Sem artigo",
    selectNoTitle: "sem designação",
    needsConfirmation: "Confirme este grupo na folha para o poder atribuir.",
    onlyAreas: "só áreas",
    viewSheet: "Ver na folha",
    assigned: "{name} atribuído ao artigo {article}.",
    unassigned: "{name} retirado do mapa.",
  },
  errors: {
    generic: "Não foi possível guardar. Tente de novo.",
    rateLimited:
      "Fez demasiadas alterações seguidas. Tente de novo dentro de alguns minutos.",
    notFound: "Este elemento já não existe. Recarregue a página.",
    notConfirmed: "Só um grupo confirmado pode ser atribuído a um artigo.",
    incompatibleUnit:
      "Um comprimento só se mede em metros: escolha um artigo em m ou mude a unidade do artigo.",
    incompatibleGroups:
      "Há comprimentos atribuídos a este artigo, que não se medem em m² nem em m³. Retire-os primeiro.",
    tooMany: "O mapa chegou ao limite de capítulos e artigos.",
    chapterTitle: "Escreva o título do capítulo.",
    thickness: "Indique uma espessura entre 0,001 m e 100 m.",
  },
  workbook: {
    mapSheet: "Mapa de Quantidades",
    traceSheet: "Rasto",
    map: {
      article: "Artigo",
      title: "Designação",
      unit: "Un.",
      quantity: "Quantidade",
      chapterTotal: "Total do capítulo {code}",
    },
    trace: {
      article: "Artigo",
      sheet: "Folha",
      group: "Grupo",
      quantity: "Quantidade",
      state: "Estado",
    },
    sheetLabel: "{file} · folha {page}",
    groupLabel: "Grupo {n}",
    units: { m: "m", m2: "m²", m3: "m³" },
    states: {
      counts: "Confirmado",
      pending: "Por confirmar (não conta)",
      rejected: "Rejeitado (não conta)",
      incompatible: "Unidade incompatível (não conta)",
      no_thickness: "Falta a espessura (não conta)",
      no_measure: "Sem esta medida (não conta)",
    },
  },
};

const en: MapCopy = {
  metaTitle: "Quantity map",
  link: "Quantity map",
  back: "Back to the project",
  title: "Quantity map",
  projectLine: "Project: {name}",
  intro:
    "Organise the confirmed measurements into chapters and items and export the map to Excel. The file's «Trace» sheet takes every quantity back to the sheet and the group it came from.",
  units: { m: "m", m2: "m²", m3: "m³" },
  unitNames: { m: "m (length)", m2: "m² (area)", m3: "m³ (volume)" },
  export: {
    title: "Export",
    button: "Export to Excel",
    preparing: "Preparing the file…",
    done: "File «{name}» downloaded.",
    blockedTitle: "It cannot be exported yet:",
    nothingAssigned: "Assign at least one measurement to an item.",
    missingTitles: "{n} items have no description.",
    missingTitlesOne: "1 item has no description.",
    staleSheets:
      "{n} sheets with measurements in the map changed scale after they were measured. Process them again to recalculate.",
    staleSheetsOne:
      "1 sheet with measurements in the map changed scale after it was measured. Process it again to recalculate.",
    ready: "Ready to export. Items: {articles} · Chapters: {chapters}.",
    errors: {
      rateLimited: "You exported too many times. Try again in a few minutes.",
      blocked: "The map changed in the meantime. Check the notes above and try again.",
      generic: "The map could not be exported. Try again.",
    },
  },
  structure: {
    title: "Map structure",
    empty: "There are no chapters yet. Create the first one to start the map.",
    newChapter: {
      label: "Title of the new chapter",
      placeholder: "E.g. Pavements",
      add: "Add chapter",
    },
    chapter: {
      codeLabel: "Code of chapter {code}",
      titleLabel: "Title of chapter {code}",
      save: "Save chapter {code}",
      remove: "Delete chapter {code}",
      noArticles: "This chapter has no items yet.",
      total: "Chapter total",
      noTotal: "No quantities",
    },
    article: {
      codeLabel: "Code of item {code}",
      titleLabel: "Description of item {code}",
      titlePlaceholder: "Description",
      unitLabel: "Unit of item {code}",
      thicknessLabel: "Thickness of item {code} (m)",
      thicknessHint: "Thickness in metres, for example 0.05.",
      save: "Save item {code}",
      remove: "Delete item {code}",
      add: "New item in chapter {code}",
      missingTitle: "Description missing",
      quantity: "Quantity: {value} {unit}",
      counted: "{n} measurements count",
      countedOne: "1 measurement counts",
      noneCounted: "No measurements counting",
      uncounted: "{n} assigned measurements do not count",
      uncountedOne: "1 assigned measurement does not count",
    },
    heading: "Chapter",
    articleHeading: "Items",
    fields: {
      code: "Code",
      title: "Description",
      unit: "Unit",
      thickness: "Thickness (m)",
    },
    actions: { save: "Save", remove: "Delete", addArticle: "New item" },
    saved: "Saved.",
    created: "Created.",
    removed: "Deleted.",
    remove: {
      chapterTitle: "Delete chapter {code}?",
      articleTitle: "Delete item {code}?",
      chapterBody:
        "The chapter and its items leave the map. The measurements assigned to them become free: the groups and their review are kept.",
      articleBody:
        "The item leaves the map. The measurements assigned to it become free: the groups and their review are kept.",
      confirm: "Delete",
      cancel: "Cancel",
      removing: "Deleting…",
    },
  },
  measurements: {
    title: "Measurements",
    intro:
      "Every confirmed group of a processed sheet can go into an item. A group is in one item at a time: choosing another moves it there. Only confirmed groups count towards the quantities.",
    empty:
      "There are no processed sheets in this project yet. Process and review a sheet to have measurements to assign.",
    emptyLink: "Go to the project's sheets",
    tableLabel: "Measurements table",
    caption:
      "Groups of the project's processed sheets. Choose the item of every confirmed group.",
    columns: {
      measurement: "Measurement",
      quantity: "Quantity",
      state: "Status",
      article: "Item",
    },
    sheetLabel: "{file} · sheet {page}",
    groupLabel: "Group {n}",
    area: "{value} m²",
    perimeter: "perimeter {value} m",
    length: "{value} m",
    states: { pending: "To review", confirmed: "Confirmed", rejected: "Rejected" },
    lineStates: {
      counts: "Confirmed",
      pending: "Not confirmed (does not count)",
      rejected: "Rejected (does not count)",
      incompatible: "Unit does not fit (does not count)",
      no_thickness: "Thickness missing (does not count)",
      no_measure: "No such measure (does not count)",
    },
    recalc: "Recalculating: the scale changed after processing",
    selectLabel: "Item of {name}",
    selectNone: "No item",
    selectNoTitle: "no description",
    needsConfirmation: "Confirm this group on the sheet to be able to assign it.",
    onlyAreas: "areas only",
    viewSheet: "View on the sheet",
    assigned: "{name} assigned to item {article}.",
    unassigned: "{name} taken out of the map.",
  },
  errors: {
    generic: "It could not be saved. Try again.",
    rateLimited: "You made too many changes in a row. Try again in a few minutes.",
    notFound: "This no longer exists. Reload the page.",
    notConfirmed: "Only a confirmed group can be assigned to an item.",
    incompatibleUnit:
      "A length can only be measured in metres: choose an item in m or change the item's unit.",
    incompatibleGroups:
      "Lengths are assigned to this item, and they cannot be measured in m² or m³. Take them out first.",
    tooMany: "The map reached its limit of chapters and items.",
    chapterTitle: "Write the chapter's title.",
    thickness: "Enter a thickness between 0.001 m and 100 m.",
  },
  workbook: {
    mapSheet: "Quantity Map",
    traceSheet: "Trace",
    map: {
      article: "Item",
      title: "Description",
      unit: "Unit",
      quantity: "Quantity",
      chapterTotal: "Chapter {code} total",
    },
    trace: {
      article: "Item",
      sheet: "Sheet",
      group: "Group",
      quantity: "Quantity",
      state: "Status",
    },
    sheetLabel: "{file} · sheet {page}",
    groupLabel: "Group {n}",
    units: { m: "m", m2: "m²", m3: "m³" },
    states: {
      counts: "Confirmed",
      pending: "Not confirmed (does not count)",
      rejected: "Rejected (does not count)",
      incompatible: "Unit does not fit (does not count)",
      no_thickness: "Thickness missing (does not count)",
      no_measure: "No such measure (does not count)",
    },
  },
};

export const mapCopy: Record<Locale, MapCopy> = { pt, en };

/** The copy a page needs: the words of the Excel file stay on the server. */
export function mapPageCopy(locale: Locale): Omit<MapCopy, "workbook"> {
  const { workbook, ...page } = mapCopy[locale];
  void workbook;
  return page;
}
