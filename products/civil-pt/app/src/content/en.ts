import type { Dictionary } from "./types";

export const en: Dictionary = {
  meta: {
    homeTitle: "Quantity takeoff from PDF plans, with a trace | {name}",
    description:
      "Measures vector PDF plans, shows every quantity on the drawing and exports the bill of quantities to Excel, with a trace to the sheet. Request a demo.",
    pricingTitle: "Pricing: per-tender pass or monthly | {name}",
    pricingDescription:
      "A per-tender pass or a monthly plan, in euros with no lock-in. Pick the sheet bundle that fits the tender. Prices exclude VAT.",
    ogCaption: "Every quantity, traced to the sheet",
  },
  a11y: {
    skipToContent: "Skip to main content",
    primaryNav: "Main navigation",
    footerNav: "Legal and company links",
    languageNav: "Language",
    languageSwitchTo: "Switch language to {language}",
    homeLink: "{name} - home page",
    externalLink: "(opens in a new tab)",
  },
  nav: {
    features: "Features",
    howItWorks: "How it works",
    pricing: "Pricing",
    faq: "FAQ",
    cta: "Request a demo",
  },
  hero: {
    eyebrow: "For estimators of paving, landscaping and utility works",
    title: "Every quantity, traced to the sheet",
    subtitle:
      "{name} reads vector PDF plans exported from CAD, shows each quantity on the drawing for you to confirm, and exports the bill of quantities to Excel.",
    primaryCta: "Request a demo",
    secondaryCta: "See how it works",
    note: "Reads vector PDF exported from CAD only. It does not read DWG or scanned PDF.",
  },
  problem: {
    title: "Measuring by hand costs hours, and the number must hold up",
    intro: "The tender lands, the clock starts, and the drawings arrive as PDF.",
    items: [
      {
        title: "Hours of manual takeoff",
        body: "Paving areas, kerbs, drainage channels and pipes measured one by one across the PDF, AutoCAD and Excel, with the deadline running.",
      },
      {
        title: "Hard-to-defend numbers",
        body: "Handing a figure to the technical director or the supervisor without knowing which drawing it came from costs time and trust.",
      },
      {
        title: "Deadlines that do not wait",
        body: "Sending more bids in less time is easy to ask for and hard to deliver without leaving something out.",
      },
    ],
  },
  features: {
    title: "What {name} does",
    intro:
      "Geometry is read from the PDF and reviewed by you, on the drawing, before anything is exported.",
    items: [
      {
        title: "Quantities read from the drawing",
        body: "Areas, perimeters and lengths come from the vector PDF's geometry, converted to the sheet's scale, with no measuring by eye.",
      },
      {
        title: "Confirmed on the drawing",
        body: "Each group of elements is highlighted on the sheet. Accept or reject it right there, in the table or from the keyboard.",
      },
      {
        title: "Excel with a trace",
        body: 'The bill of quantities comes in chapters, items and units, with a "Trace" sheet that links every quantity to its sheet and group.',
      },
      {
        title: "Portuguese-first, in euros",
        body: "Interface in European Portuguese or English, Portuguese measurement terms and prices in euros, per tender or monthly, with no lock-in.",
      },
      {
        title: "Files stored in the EU",
        body: "PDFs sit in private EU storage and can be deleted. In this version, your drawings are not sent to any AI provider.",
      },
      {
        title: "Honest about its limits",
        body: "Images, scans and DWG are refused with a clear message. Volumes that depend on cross-sections are left out.",
      },
    ],
  },
  howItWorks: {
    title: "How it works",
    intro: "From PDF to bill of quantities in three steps.",
    steps: [
      {
        title: "Upload the PDF",
        body: "Create a project and upload the drawings. The file goes straight to private storage.",
      },
      {
        title: "Confirm on the drawing",
        body: "Check the scale, review each group on the sheet and accept or reject. The review is always yours.",
      },
      {
        title: "Export to Excel",
        body: "Assign groups to items and export the bill, with the Trace sheet to justify every quantity.",
      },
    ],
  },
  pricing: {
    title: "Pricing per tender or per month",
    intro:
      "A per-tender pass with one payment, or a monthly plan. In euros, with no lock-in.",
    teaserTitle: "Pay per tender",
    teaserIntro:
      "Sheet bundles from {price}, excluding VAT, with no subscription required.",
    teaserCta: "See all pricing",
    perMonth: "/ month",
    perYear: "/ year",
    oneTime: "one-time payment",
    free: "Free",
    mostPopular: "Recommended",
    ctaCheckout: "Choose {plan}",
    ctaWaitlist: "Request a demo",
    ctaContact: "Talk to us",
    redirecting: "Redirecting to checkout...",
    checkoutError: "We could not start the payment. Please try again in a moment.",
    checkoutNotConfigured:
      "Online payment is not available yet. Request a demo and we will let you know when it is.",
    checkoutSuccess:
      "Thank you! We received your payment and the confirmation follows in a moment.",
    checkoutCancelled: "Payment cancelled. You have not been charged.",
    taxNote: "Prices in euros, excluding VAT. Any VAT that applies is shown at checkout.",
    included: "What is included",
  },
  faq: {
    title: "Frequently asked questions",
    intro: "Cannot find the answer you need? Write to us and we will reply.",
    items: [
      {
        question: "What files does it read, and what does it measure?",
        answer:
          "It reads vector PDF exported from CAD. It measures areas, perimeters and lengths on plan (paving, kerbs, channels, pipes). It does not read DWG, images or scanned PDF, and it does not measure volumes that depend on sections, levels or slopes.",
      },
      {
        question: "Can I rely on the quantities?",
        answer:
          'The geometry is read straight from the PDF, but the review is always yours. You confirm each group on the drawing before exporting, and the Excel "Trace" sheet shows where each number comes from. {name} does not certify measurements.',
      },
      {
        question: "Does it use artificial intelligence?",
        answer:
          "Not in this version. Geometry is read directly from the vector PDF, with no estimates from an AI model, and your drawings are not sent to any AI provider.",
      },
      {
        question: "Where are my files stored?",
        answer:
          "In private storage in the EU, accessible only to your account. You can delete a project at any time. Files are not used to train AI models. Details are in the privacy policy.",
      },
      {
        question: "What does it cost, and what about VAT?",
        answer:
          "Prices are in euros and exclude VAT, on the pricing page. Any VAT that applies is shown at checkout. Every new account gets 5 evaluation sheets, valid for 14 days, with no card needed.",
      },
      {
        question: "Can I cancel or get a refund?",
        answer:
          "A subscription cancels in two clicks with no lock-in. On a first purchase, refunds are made on request within 14 days of payment: in full if no sheet was used, or pro rata to the unused sheets.",
      },
      {
        question: "I already use Bluebeam or CYPE Arquimedes. What is this for?",
        answer:
          "{name} is not estimating software: it has no price databases and does not export BC3 in this version. It gets the quantities from a vector PDF plan, with a trace, and hands them over in Excel to the tool you already use.",
      },
      {
        question: "Are support and the interface available in Portuguese?",
        answer:
          "Yes. The interface, the terminology and e-mail support are in European Portuguese. The interface is also available in English.",
      },
    ],
  },
  cta: {
    title: "See one of your sheets measured in {name}",
    body: "Leave your e-mail to request a demo. If you like, we can use a sheet from one of your tenders.",
  },
  waitlist: {
    emailLabel: "Email address",
    emailPlaceholder: "name@company.com",
    submit: "Request a demo",
    submitting: "Sending...",
    consentPrefix:
      "I agree to be contacted about this demo request, and I have read the ",
    consentLinkText: "privacy policy",
    consentSuffix: ". I can withdraw my consent at any time.",
    errors: {
      emailRequired: "Enter your email address.",
      emailInvalid: "Enter a valid email address, for example name@example.com.",
      consentRequired: "Please tick the box to confirm you agree.",
      generic: "Something went wrong. Please try again.",
      rateLimited: "Too many attempts. Please wait a few minutes and try again.",
      unavailable: "The waitlist is temporarily unavailable. Please try again later.",
      summary: "Please fix the following:",
    },
    successTitle: "Request received",
    successBody: "Thank you. We will reply by email to arrange the demo.",
  },
  consent: {
    regionLabel: "Cookie preferences",
    title: "Your privacy choices",
    body: "We would like to use analytics to understand how the site is used and improve it. They are switched off unless you agree. You can change your mind at any time.",
    policyLinkText: "Read the cookie policy",
    accept: "Accept analytics",
    reject: "Reject analytics",
    settings: "Cookie settings",
  },
  footer: {
    blurb:
      "{name} reads vector PDF plans and delivers the bill of quantities, traced to the sheet. Made in Portugal, priced in euros.",
    legalTitle: "Legal",
    contactTitle: "Contact",
    copyright: "© {year} {company} · All rights reserved.",
    complaintsBook: "Livro de Reclamações",
    complaintsBookHint:
      "Complaints book: the official electronic complaints book of Portugal",
    companyDetails: "Company details",
    vatLabel: "VAT",
    followTitle: "Follow",
    withdraw: "Withdraw from contract",
  },
  withdrawal: {
    metaDescription:
      "Withdraw online from a contract you made as a consumer, within 14 days and without giving a reason.",
    title: "Withdraw from a contract",
    intro:
      "If you bought {name} as a consumer, you can withdraw from the contract within 14 days without giving a reason. Fill in this form to tell us: you do not need to write an email.",
    policyPrefix: "The conditions and the exceptions are explained in our ",
    policyLinkText: "withdrawal policy",
    policySuffix: ".",
    nameLabel: "Your name",
    emailLabel: "Email address for the acknowledgement",
    referenceLabel: "Order or contract reference",
    referenceHint:
      "For example the order number or the invoice number from your confirmation email.",
    messageLabel: "Message (optional)",
    messageHint: "You do not have to give a reason.",
    submit: "Confirm withdrawal",
    submitting: "Sending...",
    errors: {
      nameRequired: "Enter your name.",
      emailRequired: "Enter your email address.",
      emailInvalid: "Enter a valid email address, for example name@example.com.",
      referenceRequired: "Enter the order or contract reference.",
      tooLong: "This text is too long. Please shorten it.",
      generic: "Something went wrong. Please try again.",
      rateLimited: "Too many attempts. Please wait a few minutes and try again.",
      unavailable: "The withdrawal form is temporarily unavailable.",
      delivery:
        "We could not record your statement. Please send it by email to {email} instead. Your right of withdrawal is not affected.",
      summary: "Please fix the following:",
    },
    successTitle: "Your withdrawal was received",
    successBody: "We received your statement of withdrawal on {timestamp}.",
    successReference: "Contract reference: {reference}",
    successAck:
      "An acknowledgement of receipt will be sent by email to {email}. Keep it as proof.",
    email: {
      ackSubject: "{company}: we received your withdrawal ({reference})",
      ackBody:
        "Hello {name},\n\nWe confirm that we received your statement of withdrawal from the contract on {timestamp}.\n\nContract reference: {reference}\n\nWe will process your withdrawal and refund any payments you made without undue delay, and at the latest within 14 days of receiving your statement, as described in our withdrawal policy: {policyUrl}\n\nIf you did not make this statement, please reply to this email.\n\n{company}",
      notifySubject: "Withdrawal received: {reference} ({name})",
      notifyBody:
        "A consumer withdrew from a contract through the website.\n\nReceived: {timestamp}\nName: {name}\nEmail: {email}\nContract reference: {reference}\nMessage: {message}\n\nCheck that the acknowledgement was sent to the consumer, and refund within 14 days of the date above.",
    },
  },
  legal: {
    docs: {
      privacy: {
        label: "Privacy Policy",
        description: "How we collect and use personal data.",
      },
      terms: {
        label: "Terms and Conditions",
        description: "The terms that apply when you use the service.",
      },
      cookies: {
        label: "Cookie Policy",
        description: "Which cookies and similar technologies we use.",
      },
      withdrawal: {
        label: "Right of Withdrawal",
        description: "Your right to cancel a purchase within 14 days.",
      },
      "legal-notice": {
        label: "Legal Notice",
        description: "Who we are and how to reach us.",
      },
    },
    homeBreadcrumb: "Home",
    lastUpdated: "Last updated",
    tableLabel: "Table (scrolls sideways on small screens)",
  },
  notFound: {
    title: "Page not found",
    body: "The page you are looking for does not exist or has moved.",
    home: "Back to the home page",
  },
};
