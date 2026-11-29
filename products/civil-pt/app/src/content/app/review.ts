import type { Locale } from "@/config/site";

/**
 * Copy of the review page (US-05): the sheet, the table of groups, the trust question and
 * giving a sheet back. The quoted PRD strings are exact in pt: «{confirmed} de {total}
 * confirmados», «As quantidades coincidem com o que mediria à mão?» with «Sim», «Quase» and
 * «Não», «Esta folha não funcionou» and «sem grupos válidos». `Record<Locale, ReviewCopy>` makes a
 * missing key a type error and tests/unit/content-app.test.ts compares keys and placeholders.
 */
export interface ReviewCopy {
  metaTitle: string;
  back: string;
  title: string;
  fileLine: string;
  recalc: string;
  notReady: { title: string; body: string };
  viewer: {
    label: string;
    toolbar: string;
    zoomIn: string;
    zoomOut: string;
    fit: string;
    loading: string;
    pdfError: string;
    geometryError: string;
    renderError: string;
    howTo: string;
    highlighted: string;
    nothingHighlighted: string;
  };
  table: {
    title: string;
    /** The name of the scrollable region around the table (it must differ from the title). */
    tableLabel: string;
    caption: string;
    group: string;
    kind: string;
    elements: string;
    quantity: string;
    actions: string;
    name: string;
    kindArea: string;
    kindLength: string;
    elementsCount: string;
    elementsOne: string;
    area: string;
    perimeter: string;
    length: string;
    penLabel: string;
    penNone: string;
    penOther: string;
    show: string;
    accept: string;
    reject: string;
    acceptLabel: string;
    rejectLabel: string;
    states: { pending: string; confirmed: string; rejected: string };
    empty: string;
  };
  progress: string;
  totals: {
    title: string;
    confirmed: string;
    pending: string;
    area: string;
    length: string;
    none: string;
    note: string;
  };
  undo: { button: string; label: string };
  shortcuts: { title: string; items: { keys: string; action: string }[] };
  trust: {
    title: string;
    yes: string;
    almost: string;
    no: string;
    later: string;
    ask: string;
    sending: string;
    thanks: { yes: string; almost: string; no: string };
    answered: string;
    answers: { yes: string; almost: string; no: string };
    error: string;
  };
  returnCredit: {
    button: string;
    hint: string;
    title: string;
    body: string;
    confirm: string;
    cancel: string;
    sending: string;
    done: string;
    errors: {
      hasConfirmed: string;
      returnLimit: string;
      notReady: string;
      rateLimited: string;
      generic: string;
    };
  };
  returned: { badge: string; body: string };
  errors: { action: string; rateLimited: string; locked: string };
}

const pt: ReviewCopy = {
  metaTitle: "Rever folha",
  back: "Voltar ao projeto",
  title: "Rever a folha {n}",
  fileLine: "{file}",
  recalc:
    "A escala mudou depois do processamento: as quantidades abaixo são as da escala antiga. Processe a folha de novo (não gasta folhas) para as recalcular.",
  notReady: {
    title: "Esta folha ainda não tem grupos para rever",
    body: "Só se revê uma folha que já foi processada. Volte ao projeto e carregue em «Processar».",
  },
  viewer: {
    label: "Folha {n} de {file}",
    toolbar: "Zoom e vista da folha",
    zoomIn: "Aproximar",
    zoomOut: "Afastar",
    fit: "Ver a folha toda",
    loading: "A carregar a folha…",
    pdfError:
      "Não foi possível abrir o desenho desta folha. A tabela de grupos continua disponível.",
    geometryError:
      "Não foi possível carregar a geometria desta folha, por isso não há realce no desenho. A tabela de grupos continua disponível.",
    renderError: "O desenho não pôde ser redesenhado. Carregue em «Ver a folha toda».",
    howTo:
      "Arraste para deslocar, Ctrl e roda do rato (ou os botões) para aproximar. Com o foco aqui, use as setas para deslocar, + e − para aproximar e 0 para ver a folha toda.",
    highlighted: "Realçado: {name}, {elements}.",
    nothingHighlighted: "Nenhum grupo realçado.",
  },
  table: {
    title: "Grupos da folha",
    tableLabel: "Tabela de grupos",
    caption:
      "Grupos medidos nesta folha. Escolha um grupo para o ver realçado no desenho, aceite-o ou rejeite-o.",
    group: "Grupo",
    kind: "Tipo",
    elements: "Elementos",
    quantity: "Quantidade",
    actions: "Ações",
    name: "Grupo {n}",
    kindArea: "Área",
    kindLength: "Comprimento",
    elementsCount: "{n} elementos",
    elementsOne: "1 elemento",
    area: "{value} m²",
    perimeter: "perímetro {value} m",
    length: "{value} m",
    penLabel: "Traço {stroke}, preenchimento {fill}",
    penNone: "nenhum",
    penOther: "padrão",
    show: "Realçar {name} no desenho",
    accept: "Aceitar",
    reject: "Rejeitar",
    acceptLabel: "Aceitar {name}",
    rejectLabel: "Rejeitar {name}",
    states: { pending: "Por rever", confirmed: "Confirmado", rejected: "Rejeitado" },
    empty: "Esta folha não tem grupos.",
  },
  progress: "{confirmed} de {total} confirmados",
  totals: {
    title: "Totais",
    confirmed: "Confirmado",
    pending: "Por confirmar",
    area: "{value} m²",
    length: "{value} m",
    none: "—",
    note: "Os grupos rejeitados não entram em nenhum total.",
  },
  undo: { button: "Anular", label: "Anular a última ação (Ctrl+Z)" },
  shortcuts: {
    title: "Atalhos de teclado",
    items: [
      { keys: "Tab, Enter", action: "percorrer a tabela e carregar no botão em foco" },
      { keys: "↑ ↓ ou J K", action: "mudar o grupo escolhido" },
      { keys: "A", action: "aceitar o grupo escolhido" },
      { keys: "R", action: "rejeitar o grupo escolhido" },
      { keys: "Ctrl+Z", action: "anular a última ação" },
      { keys: "+ − 0", action: "aproximar, afastar, ver a folha toda" },
      { keys: "Setas (com o foco no desenho)", action: "deslocar a folha" },
    ],
  },
  trust: {
    title: "As quantidades coincidem com o que mediria à mão?",
    yes: "Sim",
    almost: "Quase",
    no: "Não",
    later: "Responder mais tarde",
    ask: "Responder à pergunta de confiança",
    sending: "A guardar…",
    thanks: {
      yes: "Obrigado. Continue a rever os restantes grupos e atribua-os a artigos no mapa de quantidades.",
      almost:
        "Obrigado. Rejeite os grupos que não coincidem e confirme os que coincidem: só estes entram nos totais.",
      no: "Obrigado. Rejeite os grupos que não coincidem. Se a folha não serve, pode devolvê-la.",
    },
    answered: "Resposta a esta folha: {answer}.",
    answers: { yes: "Sim", almost: "Quase", no: "Não" },
    error: "Não foi possível guardar a resposta. Tente de novo.",
  },
  returnCredit: {
    button: "Esta folha não funcionou",
    hint: "Só pode devolver uma folha em que não confirmou nenhum grupo.",
    title: "Devolver esta folha?",
    body: "A folha volta ao seu saldo e fica marcada como «sem grupos válidos». Os grupos ficam só para consulta. Pode processá-la de novo mais tarde: isso gasta uma folha.",
    confirm: "Devolver a folha",
    cancel: "Cancelar",
    sending: "A devolver…",
    done: "Folha devolvida ao saldo.",
    errors: {
      hasConfirmed: "Já confirmou grupos nesta folha, por isso não pode devolvê-la.",
      returnLimit:
        "Já devolveu 3 folhas do mesmo lote, que é o máximo. Contacte o apoio se precisar de ajuda.",
      notReady: "Só se pode devolver uma folha que já foi processada.",
      rateLimited: "Demasiados pedidos. Tente de novo daqui a pouco.",
      generic: "Não foi possível devolver a folha. Tente de novo.",
    },
  },
  returned: {
    badge: "Sem grupos válidos",
    body: "Devolveu esta folha ao saldo: não há nada para rever. Os grupos ficam só para consulta.",
  },
  errors: {
    action: "Não foi possível guardar a alteração. Tente de novo.",
    rateLimited: "Demasiadas alterações seguidas. Aguarde um pouco e tente de novo.",
    locked:
      "Esta folha já não pode ser revista (foi devolvida ou está a ser processada de novo).",
  },
};

const en: ReviewCopy = {
  metaTitle: "Review sheet",
  back: "Back to the project",
  title: "Review sheet {n}",
  fileLine: "{file}",
  recalc:
    "The scale changed after processing: the quantities below are those of the old scale. Process the sheet again (it uses no sheets) to recalculate them.",
  notReady: {
    title: "This sheet has no groups to review yet",
    body: "Only a processed sheet can be reviewed. Go back to the project and press “Process”.",
  },
  viewer: {
    label: "Sheet {n} of {file}",
    toolbar: "Sheet zoom and view",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Show the whole sheet",
    loading: "Loading the sheet…",
    pdfError:
      "The drawing of this sheet could not be opened. The table of groups still works.",
    geometryError:
      "The geometry of this sheet could not be loaded, so there is no highlight on the drawing. The table of groups still works.",
    renderError: "The drawing could not be redrawn. Press “Show the whole sheet”.",
    howTo:
      "Drag to move the sheet, Ctrl and the mouse wheel (or the buttons) to zoom. With focus here, use the arrow keys to move, + and − to zoom and 0 to show the whole sheet.",
    highlighted: "Highlighted: {name}, {elements}.",
    nothingHighlighted: "No group highlighted.",
  },
  table: {
    title: "Groups on the sheet",
    tableLabel: "Table of groups",
    caption:
      "Groups measured on this sheet. Choose a group to see it highlighted on the drawing, then accept or reject it.",
    group: "Group",
    kind: "Type",
    elements: "Elements",
    quantity: "Quantity",
    actions: "Actions",
    name: "Group {n}",
    kindArea: "Area",
    kindLength: "Length",
    elementsCount: "{n} elements",
    elementsOne: "1 element",
    area: "{value} m²",
    perimeter: "perimeter {value} m",
    length: "{value} m",
    penLabel: "Stroke {stroke}, fill {fill}",
    penNone: "none",
    penOther: "pattern",
    show: "Highlight {name} on the drawing",
    accept: "Accept",
    reject: "Reject",
    acceptLabel: "Accept {name}",
    rejectLabel: "Reject {name}",
    states: { pending: "To review", confirmed: "Confirmed", rejected: "Rejected" },
    empty: "This sheet has no groups.",
  },
  progress: "{confirmed} of {total} confirmed",
  totals: {
    title: "Totals",
    confirmed: "Confirmed",
    pending: "To confirm",
    area: "{value} m²",
    length: "{value} m",
    none: "—",
    note: "Rejected groups are not in any total.",
  },
  undo: { button: "Undo", label: "Undo the last action (Ctrl+Z)" },
  shortcuts: {
    title: "Keyboard shortcuts",
    items: [
      {
        keys: "Tab, Enter",
        action: "move through the table and press the focused button",
      },
      { keys: "↑ ↓ or J K", action: "change the chosen group" },
      { keys: "A", action: "accept the chosen group" },
      { keys: "R", action: "reject the chosen group" },
      { keys: "Ctrl+Z", action: "undo the last action" },
      { keys: "+ − 0", action: "zoom in, zoom out, show the whole sheet" },
      { keys: "Arrows (focus on the drawing)", action: "move the sheet" },
    ],
  },
  trust: {
    title: "Do the quantities match what you would measure by hand?",
    yes: "Yes",
    almost: "Almost",
    no: "No",
    later: "Answer later",
    ask: "Answer the trust question",
    sending: "Saving…",
    thanks: {
      yes: "Thank you. Keep reviewing the other groups and assign them to articles in the quantity map.",
      almost:
        "Thank you. Reject the groups that do not match and confirm those that do: only those count in the totals.",
      no: "Thank you. Reject the groups that do not match. If the sheet is of no use, you can give it back.",
    },
    answered: "Answer for this sheet: {answer}.",
    answers: { yes: "Yes", almost: "Almost", no: "No" },
    error: "The answer could not be saved. Try again.",
  },
  returnCredit: {
    button: "This sheet did not work",
    hint: "You can only give back a sheet in which you confirmed no group.",
    title: "Give this sheet back?",
    body: "The sheet goes back to your balance and is marked “no valid groups”. Its groups stay for reference only. You can process it again later: that uses one sheet.",
    confirm: "Give the sheet back",
    cancel: "Cancel",
    sending: "Giving back…",
    done: "Sheet given back to your balance.",
    errors: {
      hasConfirmed:
        "You already confirmed groups on this sheet, so it cannot be given back.",
      returnLimit:
        "You already gave back 3 sheets of the same lot, which is the maximum. Contact support if you need help.",
      notReady: "Only a sheet that was already processed can be given back.",
      rateLimited: "Too many requests. Try again in a moment.",
      generic: "The sheet could not be given back. Try again.",
    },
  },
  returned: {
    badge: "No valid groups",
    body: "You gave this sheet back to your balance: there is nothing to review. Its groups stay for reference only.",
  },
  errors: {
    action: "The change could not be saved. Try again.",
    rateLimited: "Too many changes in a row. Wait a moment and try again.",
    locked:
      "This sheet can no longer be reviewed (it was given back or is being processed again).",
  },
};

export const reviewCopy: Record<Locale, ReviewCopy> = { pt, en };
