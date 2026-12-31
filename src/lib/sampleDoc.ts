import type { DocumentRecord } from '../types.ts';

export function createSampleDocument(): DocumentRecord {
  const now = Date.now();
  return {
    id: 'sample-botanical-typography',
    sourceType: 'sample',
    createdAt: now,
    updatedAt: now,
    metadata: {
      title: 'Notes on Quiet Paper & Botanical Field Plates',
      author: 'Hannah Lindholm',
      publishedDate: 'March 14, 2026',
      siteName: 'Archival Folio',
      sourceUrl: 'local://sample/quiet-paper-field-plates',
      customHeader: 'ampersand Reading Edition',
      customFooter: 'Printed locally — no tracking data retained',
      showTitle: true,
      showByline: true,
      showDate: true,
      showSourceUrl: false,
      showCustomHeader: false,
      showCustomFooter: false,
    },
    blocks: [
      {
        id: 'smp-p1',
        type: 'paragraph',
        text: 'Most pages published for the screen assume the reader never intends to keep them. Sticky headers hover over the top margin, newsletters interrupt every fourth paragraph, and subtle tracking scripts follow the scroll bar down the page. Preparing an article for paper means restoring a quieter agreement between author, ink, and sheet.',
      },
      {
        id: 'smp-img1',
        type: 'image',
        src: './src/assets/images/sample_botanical_herbarium_1798572893682.jpg',
        alt: 'Pressed woodland fern fronds and lichen specimens arranged on cotton rag paper beside a wooden frame and notebook.',
        caption: 'Figure 1. Woodland fern and lichen study arranged on cotton rag paper under diffused north window light.',
      },
      {
        id: 'smp-h1',
        type: 'heading',
        level: 2,
        text: 'Why Margins Carry Half the Meaning',
      },
      {
        id: 'smp-p2',
        type: 'paragraph',
        text: 'In nineteenth-century herbarium folios, the blank border around a pressed fern was never wasted space. Collectors needed room for pencil notes, collection dates, altitude measurements, and cross-references added years later. The same principle applies to modern reading copies saved as PDF: generous leading and honest margins invite annotation instead of fatigue.',
      },
      {
        id: 'smp-quote1',
        type: 'blockquote',
        text: 'A durable page does not shout for attention. It strips away everything temporary so that the argument, the illustration, and the reader’s own margin notes can sit comfortably side by side.',
        attribution: 'Field Printing Manual, Fourth Edition',
      },
      {
        id: 'smp-h2',
        type: 'heading',
        level: 2,
        text: 'Practical Checklist Before Printing',
      },
      {
        id: 'smp-list1',
        type: 'list',
        ordered: true,
        items: [
          'Switch to Delete mode to click away leftover captions, related-link teasers, or decorative callouts.',
          'Scale images down—or hide them completely—when saving ink or archiving text-heavy essays.',
          'Highlight key passages and attach brief study notes formatted either in the margin or as endnotes.',
          'Verify your header title, date, and footer note, then print directly to paper or Save as PDF.',
        ],
      },
      {
        id: 'smp-img2',
        type: 'image',
        src: './src/assets/images/sample_printing_press_1798572893275.jpg',
        alt: 'Vintage wooden letterpress blocks, an open linen-bound notebook, and a brass ruler resting on a dark slate table.',
        caption: 'Figure 2. Proportional rulers and hand-bound signatures guide consistent measure and line spacing.',
      },
      {
        id: 'smp-h3',
        type: 'heading',
        level: 2,
        text: 'Recommended Measure by Output Medium',
      },
      {
        id: 'smp-table1',
        type: 'table',
        headers: ['Format', 'Type Size', 'Leading', 'Ideal Measure'],
        rows: [
          ['Compact Reader PDF', '13–14 px', '1.45', '58–66 characters'],
          ['Standard US Letter / A4', '15–16 px', '1.65', '64–74 characters'],
          ['Large Print Study Copy', '18–21 px', '1.75', '52–62 characters'],
        ],
      },
      {
        id: 'smp-h4',
        type: 'heading',
        level: 3,
        text: 'Local Print Stylesheet Rule',
      },
      {
        id: 'smp-p3',
        type: 'paragraph',
        text: 'Every document rendered in ampersand outputs pure black ink on a clean white ground at print time, while preserving your chosen highlights and structured notes:',
      },
      {
        id: 'smp-code1',
        type: 'code',
        language: 'css',
        code: `@page {\n  margin: 0.7in 0.75in;\n}\n@media print {\n  body { background: #FFFFFF; color: #000000; }\n  mark { print-color-adjust: exact; }\n}`,
      },
      {
        id: 'smp-divider',
        type: 'divider',
      },
      {
        id: 'smp-p4',
        type: 'paragraph',
        text: 'Try switching between Delete, Edit Text, and Highlight in the left rail to reshape this sample folio, or open New Document in the top bar to fetch a web page or paste HTML offline.',
      },
    ],
    highlights: [
      {
        id: 'smp-hl1',
        blockId: 'smp-p2',
        start: 109,
        end: 199,
        color: 'moss',
        quote: 'Collectors needed room for pencil notes, collection dates, altitude measurements, and cross-references',
        note: 'Good reminder to keep margin notes active when printing research essays.',
      },
    ],
  };
}
