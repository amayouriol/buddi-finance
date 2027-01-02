// Buddi icons: one set for the whole app, and the rules that choose an icon from what you write.
// The rules run in the browser. Only a name they do not know is sent to Google AI, once, with the category names.
// Amounts, dates, people, accounts and history are never sent.
// Shapes: Lucide 0.542 (https://lucide.dev), ISC License, Copyright (c) Lucide Contributors.
// Some shapes derive from Feather, MIT License, Copyright (c) 2013-2022 Cole Bemis.
const ICON_SHAPES = {
  // Money between people, drawn for Buddi. A hand is a loan, a bill is a payment; the arrow says where the money goes.
  'lend':'<path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17"/><path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/><path d="m2 16 6 6"/><path d="M12 8V1.5"/><path d="m9 4.5 3-3 3 3"/>',
  'borrow':'<path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17"/><path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/><path d="m2 16 6 6"/><path d="M12 1.5V8"/><path d="m9 5 3 3 3-3"/>',
  'pay-back':'<rect x="2" y="12" width="20" height="10" rx="2"/><circle cx="12" cy="17" r="2"/><path d="M12 9V2"/><path d="m9 5 3-3 3 3"/>',
  'paid-me':'<rect x="2" y="12" width="20" height="10" rx="2"/><circle cx="12" cy="17" r="2"/><path d="M12 2v7"/><path d="m9 6 3 3 3-3"/>',
  'shopping-cart':'<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  'beer':'<path d="M17 11h1a3 3 0 0 1 0 6h-1"/><path d="M9 12v6"/><path d="M13 12v6"/><path d="M14 7.5c-1 0-1.44.5-3 .5s-2-.5-3-.5-1.72.5-2.5.5a2.5 2.5 0 0 1 0-5c.78 0 1.57.5 2.5.5S9.44 2 11 2s2 1.5 3 1.5 1.72-.5 2.5-.5a2.5 2.5 0 0 1 0 5c-.78 0-1.5-.5-2.5-.5Z"/><path d="M5 8v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"/>',
  'wine':'<path d="M8 22h8"/><path d="M7 10h10"/><path d="M12 15v7"/><path d="M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z"/>',
  'martini':'<path d="M8 22h8"/><path d="M12 11v11"/><path d="m19 3-7 8-7-8Z"/>',
  'coffee':'<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
  'pizza':'<path d="m12 14-1 1"/><path d="m13.75 18.25-1.25 1.42"/><path d="M17.775 5.654a15.68 15.68 0 0 0-12.121 12.12"/><path d="M18.8 9.3a1 1 0 0 0 2.1 7.7"/><path d="M21.964 20.732a1 1 0 0 1-1.232 1.232l-18-5a1 1 0 0 1-.695-1.232A19.68 19.68 0 0 1 15.732 2.037a1 1 0 0 1 1.232.695z"/>',
  'ice-cream-cone':'<path d="m7 11 4.08 10.35a1 1 0 0 0 1.84 0L17 11"/><path d="M17 7A5 5 0 0 0 7 7"/><path d="M17 7a2 2 0 0 1 0 4H7a2 2 0 0 1 0-4"/>',
  'cake-slice':'<path d="M16 13H3"/><path d="M16 17H3"/><path d="m7.2 7.9-3.388 2.5A2 2 0 0 0 3 12.01V20a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-8.654c0-2-2.44-6.026-6.44-8.026a1 1 0 0 0-1.082.057L10.4 5.6"/><circle cx="9" cy="7" r="2"/>',
  'croissant':'<path d="M10.2 18H4.774a1.5 1.5 0 0 1-1.352-.97 11 11 0 0 1 .132-6.487"/><path d="M18 10.2V4.774a1.5 1.5 0 0 0-.97-1.352 11 11 0 0 0-6.486.132"/><path d="M18 5a4 3 0 0 1 4 3 2 2 0 0 1-2 2 10 10 0 0 0-5.139 1.42"/><path d="M5 18a3 4 0 0 0 3 4 2 2 0 0 0 2-2 10 10 0 0 1 1.42-5.14"/><path d="M8.709 2.554a10 10 0 0 0-6.155 6.155 1.5 1.5 0 0 0 .676 1.626l9.807 5.42a2 2 0 0 0 2.718-2.718l-5.42-9.807a1.5 1.5 0 0 0-1.626-.676"/>',
  'car':'<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  'car-taxi-front':'<path d="M10 2h4"/><path d="m21 8-2 2-1.5-3.7A2 2 0 0 0 15.646 5H8.4a2 2 0 0 0-1.903 1.257L5 10 3 8"/><path d="M7 14h.01"/><path d="M17 14h.01"/><rect width="18" height="8" x="3" y="10" rx="2"/><path d="M5 18v2"/><path d="M19 18v2"/>',
  'bus':'<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
  'train-front':'<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
  'plane':'<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  'bed-double':'<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
  'fuel':'<line x1="3" x2="15" y1="22" y2="22"/><line x1="4" x2="14" y1="9" y2="9"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/>',
  'circle-parking':'<circle cx="12" cy="12" r="10"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
  'bike':'<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>',
  'house':'<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  'droplet':'<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  'wifi':'<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  'smartphone':'<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  'laptop':'<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z"/><path d="M20.054 15.987H3.946"/>',
  'tv':'<path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/>',
  'clapperboard':'<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  'music':'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  'ticket':'<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  'party-popper':'<path d="M5.8 11.3 2 22l10.7-3.79"/><path d="M4 3h.01"/><path d="M22 8h.01"/><path d="M15 2h.01"/><path d="M22 20h.01"/><path d="m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10"/><path d="m22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17"/><path d="m11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7"/><path d="M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z"/>',
  'gamepad-2':'<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>',
  'dumbbell':'<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>',
  'scissors':'<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>',
  'sparkles':'<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  'shirt':'<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>',
  'footprints':'<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4"/><path d="M4 13h4"/>',
  'gift':'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
  'paw-print':'<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
  'stethoscope':'<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
  'glasses':'<circle cx="6" cy="15" r="4"/><circle cx="18" cy="15" r="4"/><path d="M14 15a2 2 0 0 0-2-2 2 2 0 0 0-2 2"/><path d="M2.5 13 5 7c.7-1.3 1.4-2 3-2"/><path d="M21.5 13 19 7c-.7-1.3-1.5-2-3-2"/>',
  'graduation-cap':'<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  'book-open':'<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  'landmark':'<path d="M10 18v-7"/><path d="M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
  'coins':'<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>',
  'hand-coins':'<path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17"/><path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/><path d="m2 16 6 6"/><circle cx="16" cy="9" r="2.9"/><circle cx="6" cy="5" r="3"/>',
  'handshake':'<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
  'arrow-left-right':'<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  'scale':'<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  'undo-2':'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  'users':'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  'tag':'<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  'trending-up':'<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
  'trending-down':'<path d="M16 17h6v-6"/><path d="m22 17-8.5-8.5-5 5L2 7"/>',
  'layout-dashboard':'<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  'calendar-days':'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  'arrow-up-down':'<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
  'wallet':'<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  'heart':'<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
  'ai-chat':'<path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.4-4.4A8.5 8.5 0 1 1 20.5 11.5z"/><path d="M12 7.6l.95 2.55 2.55.95-2.55.95L12 14.6l-.95-2.55-2.55-.95 2.55-.95z"/>',
  'message-circle':'<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/>',
  'settings':'<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  'check':'<path d="M20 6 9 17l-5-5"/>',
  'plus':'<path d="M5 12h14"/><path d="M12 5v14"/>',
  'external-link':'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  'log-out':'<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
  'mic':'<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
  'pencil':'<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  'square':'<rect width="18" height="18" x="3" y="3" rx="2"/>',
  'triangle-alert':'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  'info':'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  'tree-palm':'<path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/>',
  'sofa':'<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M4 18v2"/><path d="M20 18v2"/><path d="M12 4v9"/>',
  'spray-can':'<path d="M3 3h.01"/><path d="M7 5h.01"/><path d="M11 7h.01"/><path d="M3 7h.01"/><path d="M7 9h.01"/><path d="M3 11h.01"/><rect width="4" height="4" x="15" y="5"/><path d="m19 9 2 2v10c0 .6-.4 1-1 1h-6c-.6 0-1-.4-1-1V11l2-2"/><path d="m13 14 8-2"/><path d="m13 19 8-2"/>',
  'washing-machine':'<path d="M3 6h3"/><path d="M17 6h.01"/><rect width="18" height="20" x="3" y="2" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5"/>',
  'baby':'<path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M15 12h.01"/><path d="M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/><path d="M9 12h.01"/>',
  'trophy':'<path d="M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978"/><path d="M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978"/><path d="M18 9h1.5a1 1 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/><path d="M6 9H4.5a1 1 0 0 1 0-5H6"/>',
  'file-text':'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  'drumstick':'<path d="M15.4 15.63a7.875 6 135 1 1 6.23-6.23 4.5 3.43 135 0 0-6.23 6.23"/><path d="m8.29 12.71-2.6 2.6a2.5 2.5 0 1 0-1.65 4.65A2.5 2.5 0 1 0 8.7 18.3l2.59-2.59"/>',
  'sandwich':'<path d="m2.37 11.223 8.372-6.777a2 2 0 0 1 2.516 0l8.371 6.777"/><path d="M21 15a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-5.25"/><path d="M3 15a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h9"/><path d="m6.67 15 6.13 4.6a2 2 0 0 0 2.8-.4l3.15-4.2"/><rect width="20" height="4" x="2" y="11" rx="1"/>',
  'fish':'<path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6Z"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33"/><path d="M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4"/><path d="m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98"/>',
  'soup':'<path d="M12 21a9 9 0 0 0 9-9H3a9 9 0 0 0 9 9Z"/><path d="M7 21h10"/><path d="M19.5 12 22 6"/><path d="M16.25 3c.27.1.8.53.75 1.36-.06.83-.93 1.2-1 2.02-.05.78.34 1.24.73 1.62"/><path d="M11.25 3c.27.1.8.53.74 1.36-.05.83-.93 1.2-.98 2.02-.06.78.33 1.24.72 1.62"/><path d="M6.25 3c.27.1.8.53.75 1.36-.06.83-.93 1.2-1 2.02-.05.78.34 1.24.74 1.62"/>',
  'candy':'<path d="M10 7v10.9"/><path d="M14 6.1V17"/><path d="M16 7V3a1 1 0 0 1 1.707-.707 2.5 2.5 0 0 0 2.152.717 1 1 0 0 1 1.131 1.131 2.5 2.5 0 0 0 .717 2.152A1 1 0 0 1 21 8h-4"/><path d="M16.536 7.465a5 5 0 0 0-7.072 0l-2 2a5 5 0 0 0 0 7.07 5 5 0 0 0 7.072 0l2-2a5 5 0 0 0 0-7.07"/><path d="M8 17v4a1 1 0 0 1-1.707.707 2.5 2.5 0 0 0-2.152-.717 1 1 0 0 1-1.131-1.131 2.5 2.5 0 0 0-.717-2.152A1 1 0 0 1 3 16h4"/>',
  'cup-soda':'<path d="m6 8 1.75 12.28a2 2 0 0 0 2 1.72h4.54a2 2 0 0 0 2-1.72L18 8"/><path d="M5 8h14"/><path d="M7 15a6.47 6.47 0 0 1 5 0 6.47 6.47 0 0 0 5 0"/><path d="m12 8 1-6h2"/>',
  'hamburger':'<path d="M12 16H4a2 2 0 1 1 0-4h16a2 2 0 1 1 0 4h-4.25"/><path d="M5 12a2 2 0 0 1-2-2 9 7 0 0 1 18 0 2 2 0 0 1-2 2"/><path d="M5 16a2 2 0 0 0-2 2 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 2 2 0 0 0-2-2q0 0 0 0"/><path d="m6.67 12 6.13 4.6a2 2 0 0 0 2.8-.4l3.15-4.2"/>',
  'flower-2':'<path d="M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1"/><circle cx="12" cy="8" r="2"/><path d="M12 10v12"/><path d="M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5Z"/><path d="M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z"/>',
  'camera':'<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
  'chart-pie':'<path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/>',
  'briefcase-business':'<path d="M12 12h.01"/><path d="M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M22 13a18.15 18.15 0 0 1-20 0"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  'hand-heart':'<path d="M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/><path d="m14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95"/><path d="m2 15 6 6"/><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91"/>',
  'utensils':'<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  'lightbulb':'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  'pill':'<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
  'package':'<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>'
};

// What a movement is: a bar, a taxi, a pharmacy. The type is common to everyone; the category is each person's own.
// Every type has one icon, and a category to propose until the person's own history says otherwise.
// The keys are stored, so never rename them.
const EXPENSE_TYPES = {
  groceries:{ label:'Groceries', icon:'shopping-cart', category:'Groceries' },
  restaurant:{ label:'Restaurant', icon:'utensils', category:'Eating Out' },
  coffee:{ label:'Coffee', icon:'coffee', category:'Eating Out' },
  pizza:{ label:'Pizza', icon:'pizza', category:'Eating Out' },
  burger:{ label:'Burger', icon:'hamburger', category:'Eating Out' },
  chicken:{ label:'Chicken', icon:'drumstick', category:'Eating Out' },
  seafood:{ label:'Fish and sushi', icon:'fish', category:'Eating Out' },
  soup:{ label:'Soup', icon:'soup', category:'Eating Out' },
  sandwich:{ label:'Sandwich', icon:'sandwich', category:'Eating Out' },
  bakery:{ label:'Bakery', icon:'croissant', category:'Groceries' },
  dessert:{ label:'Dessert', icon:'cake-slice', category:'Eating Out' },
  ice_cream:{ label:'Ice cream', icon:'ice-cream-cone', category:'Eating Out' },
  sweets:{ label:'Sweets', icon:'candy', category:'Groceries' },
  soft_drinks:{ label:'Soft drinks', icon:'cup-soda', category:'Groceries' },
  bar:{ label:'Bar and beer', icon:'beer', category:'Fun' },
  nightlife:{ label:'Cocktails and clubs', icon:'martini', category:'Fun' },
  wine:{ label:'Wine', icon:'wine', category:'Fun' },
  party:{ label:'Party', icon:'party-popper', category:'Fun' },
  cinema:{ label:'Cinema and theatre', icon:'clapperboard', category:'Fun' },
  streaming:{ label:'Streaming', icon:'tv', category:'Life style' },
  music:{ label:'Music', icon:'music', category:'Fun' },
  event:{ label:'Tickets', icon:'ticket', category:'Fun' },
  games:{ label:'Games', icon:'gamepad-2', category:'Fun' },
  sports:{ label:'Sports', icon:'trophy', category:'Fun' },
  gym:{ label:'Gym', icon:'dumbbell', category:'Life style' },
  taxi:{ label:'Taxi', icon:'car-taxi-front', category:'Transport' },
  bus:{ label:'Bus', icon:'bus', category:'Transport' },
  train:{ label:'Train', icon:'train-front', category:'Transport' },
  bike:{ label:'Bike', icon:'bike', category:'Transport' },
  car:{ label:'Car', icon:'car', category:'Transport' },
  fuel:{ label:'Fuel', icon:'fuel', category:'Transport' },
  parking:{ label:'Parking', icon:'circle-parking', category:'Transport' },
  travel:{ label:'Travel', icon:'plane', category:'Travel' },
  hotel:{ label:'Hotel', icon:'bed-double', category:'Travel' },
  beach:{ label:'Beach', icon:'tree-palm', category:'Travel' },
  home:{ label:'Home', icon:'house', category:'House' },
  furniture:{ label:'Furniture', icon:'sofa', category:'House' },
  cleaning:{ label:'Cleaning', icon:'spray-can', category:'House' },
  laundry:{ label:'Laundry', icon:'washing-machine', category:'Life style' },
  bills:{ label:'Electricity and bills', icon:'lightbulb', category:'Utilities' },
  water:{ label:'Water', icon:'droplet', category:'Utilities' },
  internet:{ label:'Internet', icon:'wifi', category:'Utilities' },
  phone:{ label:'Phone', icon:'smartphone', category:'Mobile' },
  tech:{ label:'Tech and apps', icon:'laptop', category:'' },
  clothes:{ label:'Clothes', icon:'shirt', category:'Clothing' },
  shoes:{ label:'Shoes', icon:'footprints', category:'Clothing' },
  beauty:{ label:'Beauty', icon:'sparkles', category:'Life style' },
  hair:{ label:'Hair', icon:'scissors', category:'Life style' },
  health:{ label:'Health', icon:'stethoscope', category:'Medical' },
  pharmacy:{ label:'Pharmacy', icon:'pill', category:'Medical' },
  glasses:{ label:'Glasses', icon:'glasses', category:'Medical' },
  pets:{ label:'Pets', icon:'paw-print', category:'Vet' },
  baby:{ label:'Baby', icon:'baby', category:'' },
  gift:{ label:'Gift', icon:'gift', category:'Gifts' },
  flowers:{ label:'Flowers', icon:'flower-2', category:'Gifts' },
  donation:{ label:'Donation', icon:'hand-heart', category:'Other expense' },
  loved_ones:{ label:'Loved ones', icon:'heart', category:'' },
  people:{ label:'People', icon:'users', category:'' },
  loan:{ label:'I lend', icon:'lend', category:'' },
  borrowed:{ label:'I borrow', icon:'borrow', category:'' },
  payment:{ label:'I pay back', icon:'pay-back', category:'' },
  paid_me:{ label:'I get paid', icon:'paid-me', category:'' },
  studies:{ label:'Studies', icon:'graduation-cap', category:'Education' },
  books:{ label:'Books', icon:'book-open', category:'Education' },
  work:{ label:'Work', icon:'briefcase-business', category:'' },
  paperwork:{ label:'Paperwork', icon:'file-text', category:'Utilities' },
  photos:{ label:'Photos', icon:'camera', category:'' },
  parcel:{ label:'Parcel', icon:'package', category:'' },
  bank:{ label:'Bank', icon:'landmark', category:'' },
  money:{ label:'Money', icon:'coins', category:'' },
  investment:{ label:'Investment', icon:'trending-up', category:'' },
  wallet:{ label:'Wallet', icon:'wallet', category:'' },
  refund:{ label:'Refund', icon:'undo-2', category:'' },
  other:{ label:'Other', icon:'tag', category:'' }
};

// The type of a movement when only its category is known.
const CATEGORY_TYPES = {
  'groceries':'groceries', 'eating out':'restaurant', 'transport':'bus', 'house':'home', 'fun':'party', 'life style':'beauty', 'utilities':'bills', 'electronics':'tech', 'other expense':'other', 'other':'other', 'uncategorized':'other',
  'gifts':'gift', 'travel':'travel', 'vet':'pets', 'clothing':'clothes', 'car':'car', 'medical':'health', 'education':'studies', 'mobile':'phone', 'career':'work', 'banco':'bank', 'bank fees':'bank',
  'salary':'work', 'freelance':'tech', 'interest':'investment', 'interest gain':'investment', 'other income':'money', 'reimbursement':'refund', 'purchase refund':'refund'
};

// Words and well-known names, most specific first: [type, words, only in these categories, unless the text has this].
// Words are compared without accents, capitals or punctuation, and a plural still matches.
const NAME_RULES = [
  ['groceries', 'metro', ['groceries']],
  ['train', 'subway', ['transport', 'travel']],
  ['groceries', 'whole foods'],
  ['fuel', 'gas', ['transport', 'car', 'travel']],
  ['parcel', 'mercado libre|mercadolibre|amazon|aliexpress|temu|ebay|courier|shipping|fedex|dhl'],
  ['gift', 'gift|regalo|secret santa|amigo secreto|navidad|christmas|cumpleanos|birthday|baby shower|babyshower'],
  ['pets', 'veterinaria|veterinario|vet|mascota|pet|pet shop|petshop|superpet|petco|petsmart|dog walker|croquetas'],
  ['music', 'spotify|apple music|concierto|concert|musica|music|music festival|karaoke'],
  ['streaming', 'netflix|hbo|hbo max|disney|disney plus|hulu|prime video|paramount|youtube|apple tv|streaming'],
  ['coffee', 'cafe|cafeteria|coffee|coffee shop|starbucks|juan valdez|dunkin|peets|philz|blue bottle|latte|cappuccino|capuccino|espresso|matcha|boba'],
  ['pizza', 'pizza|pizzeria|pizza hut|papa johns|dominos|little caesars'],
  ['burger', 'burger|hamburguesa|burger king|bembos|mcdonalds|mc donalds|wendys|five guys|shake shack|in n out'],
  ['chicken', 'pollo a la brasa|polleria|pollo|alitas|wings|kfc|popeyes|chick fil a|pardos|norkys|rokys'],
  ['seafood', 'ceviche|cebiche|cevicheria|cebicheria|sushi|poke|maki|nikkei|marisco|pescado'],
  ['soup', 'sopa|ramen|pho|caldo'],
  ['sandwich', 'sandwich|sanguche|sangucheria|sandwicheria|empanada|subway'],
  ['ice_cream', 'helado|heladeria|ice cream|gelato|gelateria|frozen yogurt|pinkberry|baskin robbins'],
  ['dessert', 'torta|postre|pastel|pasteleria|cake|dessert|cookie|galleta|crumbl|cheesecake'],
  ['bakery', 'panaderia|bakery|croissant|pan|bread|bagel|waffle|pancake'],
  ['sweets', 'chocolate|caramelo|dulce|golosina|candy|chicle'],
  ['wine', 'vino|wine|wine bar|winery|vinoteca|vinedo'],
  ['nightlife', 'trago|coctel|cocktail|cocktail bar|cocteleria|drink|discoteca|nightclub|night club|lounge|speakeasy|rooftop|pisco|licor|licoreria|happy hour'],
  ['bar', 'bar|pub|cerveza|cerveceria|chela|beer|brewery|brewing|brewpub|taproom|beer garden|biergarten|cantina|oktoberfest|octoberfest'],
  ['taxi', 'taxi|uber|cabify|didi|indrive|indriver|lyft|waymo|cab', null, 'uber eats'],
  ['bus', 'bus|autobus|micro|combi|colectivo|metropolitano|greyhound|flixbus'],
  ['train', 'metro|tren|train|bart|caltrain|amtrak|muni|tranvia'],
  ['bike', 'bici|bicicleta|bike|scooter'],
  ['fuel', 'gasolina|gasolinera|grifo|gas station|combustible|chevron|repsol|primax'],
  ['parking', 'estacionamiento|parking|cochera|peaje|toll'],
  ['car', 'car wash|lavado de auto|mecanico|soat|llanta|rental car|rent a car|alquiler de auto|carro|auto'],
  ['hotel', 'hotel|hostel|hostal|airbnb|hospedaje|resort|booking'],
  ['travel', 'vuelo|flight|aerolinea|airline|aeropuerto|airport|latam|avianca|jetsmart|jetblue|viaje|trip|tour|travel'],
  ['beach', 'playa|beach'],
  ['restaurant', 'restaurante|restaurant|resto|resto bar|restobar|comida|food|food truck|almuerzo|lunch|cena|dinner|desayuno|breakfast|brunch|menu|chifa|parrilla|parrillada|steakhouse|grill|trattoria|ristorante|osteria|taqueria|taco|burrito|chipotle|picanteria|bistro|brasserie|buffet|diner|kitchen|pasta|tapas|chilis|chillis|fridays|tgi fridays|panda express|olive garden|sweetgreen|dennys|ihop|uber eats|rappi|doordash|grubhub|pedidosya'],
  ['groceries', 'supermercado|supermarket|mercado|market|grocery|groceries|minimarket|bodega|abarrotes|wong|vivanda|plaza vea|tottus|tambo|oxxo|7 eleven|costco|trader joes|safeway|walmart|aldi|kroger|fruta|verdura|huevo|egg|leche|milk'],
  ['soft_drinks', 'gaseosa|jugo|juice|smoothie|bebida|soda'],
  ['donation', 'donacion|donation|caridad|charity'],
  ['gym', 'gym|gimnasio|smart fit|smartfit|bodytech|crossfit|yoga|pilates|fitness'],
  ['sports', 'partido|futbol|soccer|maraton|marathon|deporte|sport|tenis|tennis|padel'],
  ['hair', 'peluqueria|barberia|barber|barbershop|haircut|corte de cabello|corte de pelo|hair salon'],
  ['beauty', 'manicure|pedicure|nail|spa|facial|depilacion|skincare|maquillaje|makeup|sephora|shampoo|bloqueador|sunscreen|perfume'],
  ['cinema', 'cine|cinema|movie|pelicula|cineplanet|cinemark|cinepolis|teatro|theater|theatre'],
  ['event', 'entrada|ticket|museo|museum|evento|festival'],
  ['games', 'juego|videojuego|game|playstation|xbox|nintendo|arcade|bowling'],
  ['party', 'fiesta|party|halloween|ano nuevo|new year|new years|matrimonio|boda|wedding'],
  ['shoes', 'zapato|zapatilla|shoe|sneaker|sandalia|botas|nike|adidas'],
  ['clothes', 'ropa|clothes|clothing|vestido|casaca|jean|sastre|zara|h&m|uniqlo|old navy|nordstrom|falabella|saga falabella|ripley'],
  ['home', 'alquiler|rent|renta|hipoteca|mortgage|condominio'],
  ['furniture', 'mueble|furniture|ikea|desk|escritorio|silla|cama|colchon|sofa|decoracion|decoration|sodimac|home depot'],
  ['cleaning', 'limpieza|cleaning|detergente|lejia'],
  ['laundry', 'lavanderia|laundry|tintoreria|dry cleaning'],
  ['bills', 'luz|electricidad|electricity'],
  ['water', 'agua|water'],
  ['internet', 'internet|wifi|wi fi|comcast|xfinity'],
  ['phone', 'celular|cell phone|phone|movistar|entel|bitel|google fi|t mobile|verizon|recarga'],
  ['glasses', 'lentes|optica|oculista|optometrist|eyeglasses'],
  ['pharmacy', 'farmacia|pharmacy|medicina|medicine|inkafarma|mifarma|cvs|walgreens|pastilla|vitamina'],
  ['health', 'doctor|medico|clinica|clinic|hospital|dentista|dentist|fisioterapia|psicologo|terapia|examen medico'],
  ['books', 'libro|book|libreria|bookstore|kindle'],
  ['studies', 'universidad|university|matricula|tuition|curso|course|udemy|coursera|gmat|gre|toefl|ielts'],
  ['baby', 'bebe|baby|panal|diaper'],
  ['flowers', 'flores|flowers|floreria|florist'],
  ['photos', 'foto|photo|fotografia'],
  ['paperwork', 'tramite|pasaporte|passport|dni|brevete|visa|notaria|impuesto|tax|taxes|licencia'],
  ['tech', 'laptop|computadora|computer|cargador|charger|best buy|software|antivirus|icloud|google one|chatgpt|openai|claude|adobe|canva|apple'],
  ['refund', 'reembolso|refund|devolucion|cashback'],
  ['investment', 'inversion|investment|dividendo|dividend|interes|interest'],
  ['bank', 'comision|itf|bank fee|fee|banco|bank'],
  ['work', 'salario|sueldo|salary|payroll|gratificacion|bonus|freelance|linkedin']
];
// A specific category already says what the thing is: "vet medicine" stays with the vet. Only these details may refine it.
const CATEGORY_DETAILS = {
  'vet':[], 'gifts':['flowers', 'donation'], 'salary':[], 'banco':['refund', 'investment'], 'bank fees':['refund', 'investment'], 'mobile':[], 'career':[], 'education':['books'], 'clothing':['shoes'],
  'medical':['pharmacy', 'glasses'], 'car':['fuel', 'parking'], 'travel':['hotel', 'beach', 'taxi', 'bus', 'train', 'fuel'],
  'balance adjustment':[], 'purchase refund':[], 'other income':['refund', 'investment', 'gift'], 'interest':[], 'interest gain':[], 'reimbursement':[], 'freelance':[]
};
const KIND_ICONS = { transfer:'arrow-left-right', settlement_received:'paid-me', settlement_paid:'pay-back', balance_adjustment:'scale', shared_balance_adjustment:'scale' };

const iconText = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`´.]/g, '').replace(/[^a-z0-9&]+/g, ' ').trim();
const wholeWords = words => new RegExp('(?:^| )(' + words.split('|').sort((a, b) => b.length - a.length).join('|') + ')(?:e?s)?(?= |$)');
const compiledRules = NAME_RULES.map(([type, words, only, except]) => ({ type, only, except, pattern:wholeWords(words) }));

const typeRules = { name:new Map(), category:new Map() }; // types the person fixed, by plain text
const learnedTypes = new Map(); // what the AI answered, by plain text: { type, category }
let typeCache = new Map();

function icon(name, className = '') {
  return '<svg class="bi' + (className ? ' ' + className : '') + '" aria-hidden="true" focusable="false"><use href="#bi-' + (ICON_SHAPES[name] ? name : 'tag') + '"></use></svg>';
}
function matchName(text, category = '') {
  for (const rule of compiledRules) {
    if (rule.only && !rule.only.includes(category)) continue;
    if (rule.except && text.includes(rule.except)) continue;
    const hit = text.match(rule.pattern);
    if (hit) return { ...rule, word:hit[1] };
  }
  return null;
}
// The person's own choice for this exact name, or for the longest name of theirs contained in it.
function fixedNameType(text) {
  if (!text || !typeRules.name.size) return '';
  if (typeRules.name.has(text)) return typeRules.name.get(text);
  let best = '';
  for (const key of typeRules.name.keys()) if (key.length > best.length && (' ' + text + ' ').includes(' ' + key + ' ')) best = key;
  return best ? typeRules.name.get(best) : '';
}
// What the AI learned about this name, or about the longest learned name contained in it.
function learnedName(text) {
  if (learnedTypes.has(text)) return learnedTypes.get(text);
  let best = '';
  for (const key of learnedTypes.keys()) if (key.length > 3 && key.length > best.length && (' ' + text + ' ').includes(' ' + key + ' ')) best = key;
  return learnedTypes.get(best);
}
function automaticCategoryType(name) {
  const text = iconText(name);
  return CATEGORY_TYPES[text] || matchName(text)?.type || 'other';
}
const categoryType = name => typeRules.category.get(iconText(name)) || automaticCategoryType(name);
const typeIcon = type => EXPENSE_TYPES[type]?.icon || 'tag';
const categoryIcon = name => typeIcon(categoryType(name));
const NOT_FOOD = ['event', 'games', 'cinema', 'sports', 'music'];
function automaticType({ title, category, kind }) {
  const plain = iconText(category), learned = learnedName(iconText(title));
  // If the person files this name under another category, their category says more than the AI's guess.
  const agrees = learned && (!category || [learned.category, EXPENSE_TYPES[learned.type].category].includes(category));
  const type = matchName(iconText(title), plain)?.type || (agrees ? learned.type : ''), details = CATEGORY_DETAILS[plain];
  // A place to eat keeps a food or drink type even when its name means something else, such as "El Grifo".
  const fits = plain === 'eating out' ? ['Eating Out', 'Groceries', 'Fun'].includes(EXPENSE_TYPES[type]?.category) && !NOT_FOOD.includes(type) : !details || details.includes(type);
  // Something bought for the house is not a meal, even when its name says "kitchen".
  const meal = plain === 'house' && EXPENSE_TYPES[type]?.category === 'Eating Out';
  if (type && fits && !meal) return type;
  if (category) return categoryType(category);
  return kind === 'shared_receivable' ? 'loan' : kind === 'income' ? 'money' : kind === 'expense_refund' ? 'refund' : 'other';
}
// One answer for every screen: fixed by the person, then the name, then the category, then the kind of movement.
function transactionType(tx) {
  const key = tx.kind + '|' + tx.category + '|' + tx.title;
  if (!typeCache.has(key)) typeCache.set(key, fixedNameType(iconText(tx.title)) || automaticType(tx));
  return typeCache.get(key);
}
const transactionIcon = tx => tx.kind === 'balance_adjustment' && tx.category === 'Loan' ? (tx.adjustmentDirection === 'increase' ? 'borrow' : 'lend')
  : KIND_ICONS[tx.kind] || (tx.kind === 'income' && transactionType(tx) === 'loan' ? 'borrow' : typeIcon(transactionType(tx)));
// The icon tile of a movement. Movements that are not a purchase or income keep the icon of their kind.
function iconTile(tx, className) {
  const name = transactionIcon(tx), svg = icon(name);
  if (['lend', 'borrow', 'pay-back', 'paid-me'].includes(name)) className += ' money-flow';
  if (['borrow', 'paid-me'].includes(name)) className += ' money-in';
  if (KIND_ICONS[tx.kind] || !iconText(tx.title)) return '<span class="' + className + '">' + svg + '</span>';
  return '<button type="button" class="' + className + ' icon-edit" data-icon-tx="' + esc(tx.id) + '" title="Change icon" aria-label="Change the icon of ' + esc(tx.title) + '">' + svg + '</button>';
}
// The icon the person chose for a group, else the one its name suggests.
const groupIconOf = group => { const type = state.prefs.groupIcons?.[group.id]; return EXPENSE_TYPES[type] ? typeIcon(type) : groupIcon(group.name); };
function groupIcon(name) {
  const text = iconText(name), type = fixedNameType(text) || matchName(text)?.type;
  return type ? typeIcon(type) : /(^| )(home|casa|depa|apartment|house|hogar)( |$)/.test(text) ? 'house' : 'users';
}

/* ---------- Category suggestion: your own history first, then the words ---------- */
let historyIndex = { source:null, names:new Map() };
function categoryHistory(side) {
  if (historyIndex.source !== state.transactions) {
    historyIndex = { source:state.transactions, names:new Map() };
    for (const tx of state.transactions) { // newest first, so recent habits win
      if (!tx.category || !['personal_expense', 'shared', 'income'].includes(tx.kind)) continue;
      const key = (tx.kind === 'income' ? 'income' : 'expense') + ':' + iconText(tx.title);
      const seen = historyIndex.names.get(key) || [];
      if (seen.length < 15) { seen.push(tx.category); historyIndex.names.set(key, seen); }
    }
  }
  return text => {
    const seen = historyIndex.names.get(side + ':' + text);
    if (!seen) return '';
    const counts = new Map();
    for (const name of seen) counts.set(name, (counts.get(name) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  };
}
// The category this person uses for a type of expense: the one most of their own records have, else the usual one.
// A shared expense can carry its type, and each person sees it under their own category.
let typeHabits = { source:null, rules:null, types:new Map() };
function categoryForType(type, usual = EXPENSE_TYPES[type]?.category || '') {
  if (typeHabits.source !== state.transactions || typeHabits.rules !== typeCache) {
    typeHabits = { source:state.transactions, rules:typeCache, types:new Map() };
    for (const tx of state.transactions) {
      if (!tx.category || !['personal_expense', 'shared'].includes(tx.kind)) continue;
      const counts = typeHabits.types.get(transactionType(tx)) || new Map();
      counts.set(tx.category, (counts.get(tx.category) || 0) + 1);
      typeHabits.types.set(transactionType(tx), counts);
    }
  }
  const counts = [...(typeHabits.types.get(type) || [])].sort((a, b) => b[1] - a[1]);
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  return total >= 3 && counts[0][1] > total / 2 ? counts[0][0] : usual;
}
// Names already used in this ledger, the most frequent and recent first. Matches the start of any word.
let nameIndex = { source:null, sides:null };
const nameSide = kind => ['personal_expense', 'shared', 'shared_expense', 'expense_refund'].includes(kind) ? 'expense' : kind;
function usedNames(side) {
  if (nameIndex.source !== state.transactions) {
    nameIndex = { source:state.transactions, sides:new Map() };
    const now = Date.now();
    for (const tx of state.transactions) { // newest first, so the latest spelling is the one offered
      const key = iconText(tx.title), names = nameIndex.sides.get(nameSide(tx.kind)) || new Map();
      if (!key) continue;
      const item = names.get(key) || { key, title:tx.title.trim(), category:tx.category, kind:tx.kind, score:0 };
      item.score += 0.1 + Math.pow(0.5, Math.max(0, now - Date.parse(tx.date)) / 7776e6); // a record weighs half as much every 90 days
      names.set(key, item); nameIndex.sides.set(nameSide(tx.kind), names);
    }
  }
  return nameIndex.sides.get(side) || new Map();
}
function suggestNames(typed, side, limit = 5) {
  const text = iconText(typed);
  if (text.length < 2) return [];
  const found = [...usedNames(side).values()].filter(item => (' ' + item.key).includes(' ' + text));
  const starts = item => item.key.startsWith(text) ? 1 : 0;
  return found.sort((a, b) => starts(b) - starts(a) || b.score - a.score).slice(0, limit);
}
// The account or card this person pays with: for this name first, then for this category. Recent use weighs more.
function usualCard(title, category, currency = '') {
  const text = iconText(title), now = Date.now(), byName = new Map(), byCategory = new Map();
  for (const tx of state.transactions) {
    if (!tx.accountId || tx.status === 'draft' || !['personal_expense', 'shared'].includes(tx.kind)) continue;
    const days = Math.max(0, (now - Date.parse(tx.date)) / 864e5), account = accountFor(tx.accountId);
    if (days > 365 || !account || !state.accounts.includes(account) || (currency && account.currency !== currency)) continue;
    const add = (map, half) => map.set(account.id, (map.get(account.id) || 0) + Math.pow(0.5, days / half));
    if (text && iconText(tx.title) === text) add(byName, 60);
    if (category && tx.category === category && days <= 180) add(byCategory, 30);
  }
  const best = map => [...map].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (byName.size) return { account:accountFor(best(byName)), why:'Usual for ' + title.trim() };
  if (byCategory.size) return { account:accountFor(best(byCategory)), why:'Usual for ' + category };
  return null;
}
function suggestCategory(title, side = 'expense') {
  const text = iconText(title);
  if (!text) return '';
  const used = categoryHistory(side);
  if (used(text)) return used(text);
  if (side === 'expense') {
    const fixed = fixedNameType(text), hit = matchName(text);
    if (fixed) return categoryForType(fixed);
    if (hit) return used(hit.word) || categoryForType(hit.type);
    const learned = learnedName(text);
    if (learned) return categoryForType(learned.type, learned.category || EXPENSE_TYPES[learned.type].category);
  }
  let best = '', category = '';
  const words = text.split(' ');
  for (let from = 0; from < words.length; from++) for (let to = words.length; to > from; to--) {
    const part = words.slice(from, to).join(' ');
    if (part.length > 3 && part.length > best.length && used(part)) { best = part; category = used(part); }
  }
  return category;
}

/* ---------- Types fixed by the person ---------- */
async function loadTypeRules() {
  const result = await db.from('type_rules').select('scope, match, type, source, category');
  if (result.error) { console.warn('Buddi icon choices are unavailable:', result.error.message); return { data:[], error:null }; }
  typeRules.name.clear(); typeRules.category.clear(); learnedTypes.clear();
  for (const row of result.data) {
    if (!EXPENSE_TYPES[row.type] || !typeRules[row.scope]) continue;
    if (row.source === 'ai') learnedTypes.set(row.match, { type:row.type, category:row.category || '' });
    else typeRules[row.scope].set(row.match, row.type);
  }
  typeCache = new Map();
  return result;
}
async function saveTypeRule(scope, match, type) {
  const table = db.from('type_rules');
  const result = type ? await table.upsert({ scope, match, type, source:'user' }, { onConflict:'owner_id,scope,match,source' }) : await table.delete().eq('scope', scope).eq('match', match).eq('source', 'user');
  if (result.error) throw result.error;
  if (type) typeRules[scope].set(match, type); else typeRules[scope].delete(match);
  typeCache = new Map();
}

/* ---------- Names Buddi does not know: ask the AI once and remember the answer ---------- */
const askedNames = new Set();
function shouldAskAi(title) {
  const text = iconText(title);
  if (text.length < 3 || text.length > 60 || /\d{4}/.test(text) || askedNames.has(text)) return false;
  if (fixedNameType(text) || matchName(text) || learnedName(text)) return false;
  // Past records under a specific category, such as Gifts or Vet, already say what it is.
  if (CATEGORY_DETAILS[iconText(categoryHistory('expense')(text))]) return false;
  // People's names stay here.
  const people = new Set(state.members.concat(state.directGroup?.members || []).flatMap(member => iconText(member.display_name).split(' ')));
  return !text.split(' ').some(word => word.length > 2 && people.has(word));
}
async function learnName(title) {
  const text = iconText(title);
  askedNames.add(text);
  try {
    const result = await db.functions.invoke('parse-transaction', { body:{ classify:{ name:title.trim(), types:Object.keys(EXPENSE_TYPES), categories:categoryNames('expense') } } });
    if (result.error) throw result.error;
    const { known, type, category } = result.data || {};
    if (!known || !EXPENSE_TYPES[type]) return false;
    learnedTypes.set(text, { type, category:category || '' });
    typeCache = new Map();
    const saved = await db.from('type_rules').upsert({ scope:'name', match:text, type, category:category || null, source:'ai' }, { onConflict:'owner_id,scope,match,source' });
    if (saved.error) console.warn('Buddi could not remember this name:', saved.error.message);
    return true;
  } catch (error) {
    askedNames.delete(text); // try again next time it is written
    console.warn('Buddi could not ask the AI about this name:', error.message || error);
    return false;
  }
}
// Redraw icons in place: rebuilding a long history takes seconds.
function refreshIcons() {
  const byTx = new Map(state.transactions.map(tx => [tx.id, tx]));
  document.querySelectorAll('[data-icon-tx]').forEach(tile => {
    const tx = byTx.get(tile.dataset.iconTx), use = tile.querySelector('use'), href = tx && '#bi-' + transactionIcon(tx);
    if (href && use.getAttribute('href') !== href) use.setAttribute('href', href);
  });
  renderBudgets(); renderGroups(); renderLegend();
}

function drawIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
}
document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
  Object.entries(ICON_SHAPES).map(([name, shape]) => '<symbol id="bi-' + name + '" viewBox="0 0 24 24">' + shape + '</symbol>').join('') + '</svg>');
drawIcons();

// The rest needs app.js and features.js, which load after this file.
document.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id);

  /* ---------- Picker ---------- */
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-backdrop icon-picker hidden" id="icon-picker" role="dialog" aria-modal="true" aria-labelledby="icon-picker-title"><div class="modal-card"><div class="modal-head"><div><h2 id="icon-picker-title">Choose an icon</h2><p id="icon-picker-help"></p></div><button type="button" class="close-button" id="icon-picker-close" aria-label="Close">×</button></div>' +
    '<div class="db-tabs" id="icon-picker-scope" role="group" aria-label="Where to use it"></div><button type="button" class="icon-auto" id="icon-auto"></button><div class="icon-grid" id="icon-grid"></div><div class="form-error hidden" id="icon-picker-error" role="alert"></div></div></div>');
  const picker = byId('icon-picker');
  let target = null, returnFocus = null;
  const pickerMatch = () => iconText(target.scope === 'name' ? target.title : target.category);
  function renderPicker() {
    if (target.scope === 'group') {
      const group = groupFor(target.group), fixed = state.prefs.groupIcons?.[target.group] || '';
      byId('icon-picker-help').textContent = 'For the group ' + group.name + '.';
      byId('icon-picker-scope').classList.add('hidden');
      byId('icon-auto').innerHTML = icon(groupIcon(group.name)) + '<span><b>Automatic</b><small>' + (fixed ? 'Go back to the icon Buddi chooses' : 'In use now') + '</small></span>';
      byId('icon-auto').setAttribute('aria-pressed', String(!fixed));
      byId('icon-grid').innerHTML = Object.entries(EXPENSE_TYPES).map(([value, { label, icon:shape }]) => '<button type="button" data-pick-icon="' + value + '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + (value === fixed) + '">' + icon(shape) + '</button>').join('');
      return;
    }
    const name = target.scope === 'name', fixed = typeRules[target.scope].get(pickerMatch());
    const automatic = name ? automaticType(target) : automaticCategoryType(target.category);
    const current = fixed || (name ? fixedNameType(pickerMatch()) : '') || automatic;
    byId('icon-picker-help').textContent = name ? 'Buddi will use it every time you write “' + target.title + '”.' : 'For everything in ' + target.category + ' that has no icon of its own.';
    const scopes = [target.title && ['name', '“' + target.title + '”'], target.category && ['category', 'All ' + target.category]].filter(Boolean);
    byId('icon-picker-scope').classList.toggle('hidden', scopes.length < 2);
    byId('icon-picker-scope').innerHTML = scopes.map(([scope, label]) => '<button type="button" data-icon-scope="' + scope + '" class="' + (scope === target.scope ? 'active' : '') + '" aria-pressed="' + (scope === target.scope) + '">' + esc(label) + '</button>').join('');
    byId('icon-auto').innerHTML = icon(typeIcon(automatic)) + '<span><b>Automatic</b><small>' + (fixed ? 'Go back to the icon Buddi chooses' : 'In use now') + '</small></span>';
    byId('icon-auto').setAttribute('aria-pressed', String(!fixed));
    byId('icon-grid').innerHTML = Object.entries(EXPENSE_TYPES).map(([value, { label, icon:shape }]) => '<button type="button" data-pick-icon="' + value + '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + (value === current) + '">' + icon(shape) + '</button>').join('');
  }
  function openPicker(options) {
    target = { title:'', category:'', kind:'personal_expense', ...options };
    target.scope = target.group ? 'group' : target.title ? 'name' : 'category';
    returnFocus = document.activeElement;
    byId('icon-picker-error').classList.add('hidden');
    renderPicker();
    picker.classList.remove('hidden');
    byId('icon-auto').focus();
  }
  function closePicker() { picker.classList.add('hidden'); if (returnFocus?.isConnected) returnFocus.focus(); }
  async function pick(name) {
    if (target.scope === 'group') {
      savePreferences({ groupIcons:{ ...state.prefs.groupIcons, [target.group]:name } });
      renderGroups(); closePicker(); showToast(name ? 'Icon saved.' : 'Buddi chooses this icon again.');
      return;
    }
    try {
      await saveTypeRule(target.scope, pickerMatch(), name);
      refreshIcons();
      if (!byId('budget-settings-modal').classList.contains('hidden')) renderBudgetSettings();
      showEntryIcon();
      closePicker();
      showToast(name ? 'Icon saved. Buddi will remember it.' : 'Buddi chooses this icon again.');
    } catch (error) { byId('icon-picker-error').textContent = 'Could not save the icon. ' + (error.message || ''); byId('icon-picker-error').classList.remove('hidden'); }
  }
  picker.addEventListener('click', event => {
    if (event.target === picker || event.target.closest('#icon-picker-close')) return closePicker();
    const scope = event.target.closest('[data-icon-scope]'), choice = event.target.closest('[data-pick-icon]');
    if (scope) { target.scope = scope.dataset.iconScope; renderPicker(); }
    if (choice) pick(choice.dataset.pickIcon);
    if (event.target.closest('#icon-auto') && target.scope === 'group') { pick(''); return; }
    if (event.target.closest('#icon-auto')) { if (typeRules[target.scope].has(pickerMatch())) pick(''); else closePicker(); }
  });
  // The group card opens the group, so its icon is handled before the card sees the tap.
  for (const type of ['click', 'keydown']) byId('group-list').addEventListener(type, event => {
    const button = event.target.closest('[data-icon-group]');
    if (!button) return;
    event.stopPropagation();
    if (type === 'click') { event.stopImmediatePropagation(); openPicker({ group:button.dataset.iconGroup }); }
    else if (event.key === 'Enter' || event.key === ' ') event.stopImmediatePropagation();
  }, true);
  // Escape closes only the picker, not the form behind it.
  window.addEventListener('keydown', event => { if (event.key === 'Escape' && !picker.classList.contains('hidden')) { event.stopPropagation(); closePicker(); } }, true);
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-icon-tx],[data-icon-category]');
    if (!button) return;
    event.preventDefault();
    const tx = state.transactions.find(item => item.id === button.dataset.iconTx);
    if (tx) openPicker({ title:tx.title, category:tx.category, kind:tx.kind });
    else if (button.dataset.iconCategory) openPicker({ category:button.dataset.iconCategory });
  });

  /* ---------- Add transaction: the icon and the category follow what you write ---------- */
  const description = byId('description'), entryIcon = byId('entry-icon'), hint = byId('category-auto');
  const entryAdjustment = () => state.entryKind === 'balance_adjustment' ? { category:byId('adjustment-category').value, adjustmentDirection:byId('adjustment-direction').value } : {};
  const entrySelect = () => state.entryKind === 'income' ? byId('income-category') : ['personal_expense', 'shared_expense', 'expense_refund'].includes(state.entryKind) ? byId('category') : null;
  const entryDraft = () => ({ title:description.value.trim(), category:entrySelect()?.value || '', kind:state.entryKind === 'shared_expense' ? 'shared' : state.entryKind, ...entryAdjustment() });
  let chosen = false, base = {};
  function showEntryIcon() {
    const draft = entryDraft();
    // With nothing written yet, the preselected category is not the person's choice.
    entryIcon.innerHTML = icon(draft.title || KIND_ICONS[draft.kind] || chosen || state.editingTransactionId ? transactionIcon(draft) : 'tag');
    entryIcon.disabled = !draft.title || Boolean(KIND_ICONS[draft.kind]);
  }
  function followText() {
    const select = entrySelect();
    if (select && !chosen && !state.editingTransactionId) {
      if (!(select.id in base)) base[select.id] = select.value;
      const wanted = suggestCategory(description.value, state.entryKind === 'income' ? 'income' : 'expense');
      const found = Boolean(wanted) && [...select.options].some(option => option.value === wanted);
      select.value = found ? wanted : base[select.id];
      hint.classList.toggle('hidden', !found || select.id !== 'category');
    }
    followAccount();
    showEntryIcon();
  }
  /* The account follows too, until the person picks one */
  const account = byId('account'), accountHint = document.createElement('small');
  accountHint.className = 'field-hint hidden'; accountHint.id = 'account-auto';
  account.closest('label').append(accountHint);
  let accountChosen = false, accountBase = null;
  function followAccount(currency = '') {
    const title = description.value.trim(), select = entrySelect();
    if (accountChosen || state.editingTransactionId || !['personal_expense', 'shared_expense'].includes(state.entryKind)) { accountHint.classList.add('hidden'); return; }
    if (accountBase === null) accountBase = account.value;
    const known = usedNames('expense').has(iconText(title)), sure = chosen || !hint.classList.contains('hidden');
    const usual = title.length > 2 && (known || sure) ? usualCard(title, sure ? select?.value : '', currency) : null;
    const wanted = usual?.account && [...account.options].some(option => option.value === usual.account.id) ? usual.account.id : currency ? account.value : accountBase;
    if (account.value !== wanted) { account.value = wanted; account.dispatchEvent(new Event('change', { bubbles:true })); }
    accountHint.textContent = usual ? usual.why + '. Change it if needed.' : '';
    accountHint.classList.toggle('hidden', !usual);
  }
  account.addEventListener('change', event => { if (event.isTrusted) { accountChosen = true; accountHint.classList.add('hidden'); } });
  byId('category').addEventListener('change', event => { if (event.isTrusted) { chosen = true; followAccount(); } });
  let askTimer = null;
  const hintText = hint.textContent;
  // Ask only when the person stops writing, so half-written names are not sent.
  async function askWhenUnknown() {
    clearTimeout(askTimer);
    const title = description.value.trim(), select = entrySelect();
    if (byId('transaction-modal').classList.contains('hidden') || select?.id !== 'category' || !shouldAskAi(title)) return;
    hint.textContent = 'Asking Google AI what this is…';
    hint.classList.remove('hidden');
    const learned = await learnName(title);
    if (learned) refreshIcons();
    if (description.value.trim() !== title) return;
    hint.textContent = learned ? 'Suggested by AI. Change it if needed.' : hintText;
    followText();
    if (chosen || state.editingTransactionId) hint.classList.add('hidden');
  }
  description.addEventListener('input', () => { hint.textContent = hintText; followText(); clearTimeout(askTimer); askTimer = setTimeout(askWhenUnknown, 1500); });
  description.addEventListener('change', askWhenUnknown);
  for (const id of ['category', 'income-category']) byId(id).addEventListener('change', () => { chosen = true; hint.classList.add('hidden'); showEntryIcon(); });
  for (const id of ['adjustment-category', 'adjustment-direction']) byId(id).addEventListener('change', showEntryIcon);
  entryIcon.addEventListener('click', () => openPicker(entryDraft()));

  /* Names from your own history while you write */
  const nameList = byId('description-options');
  let offered = [], active = -1;
  function closeNames() { offered = []; active = -1; nameList.classList.add('hidden'); description.setAttribute('aria-expanded', 'false'); description.removeAttribute('aria-activedescendant'); }
  function markName(index) {
    active = index;
    [...nameList.children].forEach((node, i) => { node.classList.toggle('active', i === active); node.setAttribute('aria-selected', String(i === active)); });
    if (active < 0) description.removeAttribute('aria-activedescendant'); else description.setAttribute('aria-activedescendant', 'name-option-' + active);
  }
  function offerNames() {
    const side = nameSide(state.entryKind), typed = description.value.trim();
    offered = suggestNames(typed, side);
    if (!offered.length || (offered.length === 1 && offered[0].title === typed)) { closeNames(); return; }
    nameList.innerHTML = offered.map((item, i) => {
      const category = ['expense', 'income'].includes(side) ? suggestCategory(item.title, side) || item.category : '';
      return '<div role="option" id="name-option-' + i + '" data-name="' + i + '"><span class="category-icon">' + icon(transactionIcon({ title:item.title, category, kind:item.kind })) + '</span><b>' + esc(item.title) + '</b><small>' + esc(category) + '</small></div>';
    }).join('');
    nameList.classList.remove('hidden'); description.setAttribute('aria-expanded', 'true'); markName(-1);
  }
  function useName(index) {
    description.value = offered[index].title;
    closeNames(); followText(); clearTimeout(askTimer);
    description.classList.remove('ai-filled');
  }
  description.addEventListener('input', offerNames);
  description.addEventListener('click', offerNames);
  description.addEventListener('blur', closeNames);
  description.addEventListener('keydown', event => {
    if (!offered.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); markName((active + (event.key === 'ArrowDown' ? 1 : offered.length + (active < 0 ? 1 : 0) - 1) + offered.length) % offered.length); }
    else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); useName(active); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeNames(); }
  });
  nameList.addEventListener('pointerdown', event => event.preventDefault()); // keeps the field focused, so the tap lands
  nameList.addEventListener('mousedown', event => event.preventDefault());
  nameList.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    const option = event.target.closest('[data-name]');
    if (option) useName(Number(option.dataset.name));
  });
  // What the voice heard takes the name and category already used for it.
  const baseApplyDraft = applyAiDraft;
  applyAiDraft = function (draft) {
    const side = nameSide(draft?.transactionType), known = draft?.description && usedNames(side).get(iconText(draft.description));
    if (known) draft = Object.assign({}, draft, { description:known.title }, side === 'expense' ? { category:suggestCategory(known.title, side) || draft.category } : {});
    const filled = baseApplyDraft.call(this, draft);
    if (namedAccount(draft, state.accounts)) { accountChosen = true; accountHint.classList.add('hidden'); } // what was said wins
    else if (['personal_expense', 'shared_expense'].includes(draft?.transactionType)) {
      const picked = chosen; chosen = true;
      followAccount(['USD', 'PEN'].includes(draft.currency) ? draft.currency : '');
      chosen = picked;
      if (!accountHint.classList.contains('hidden')) { account.closest('label').classList.add('ai-filled'); if (!filled.includes('account')) filled.push('account'); }
    }
    return filled;
  };
  const baseOpenModal = openModal;
  openModal = function () { closeNames(); accountChosen = false; accountBase = null; accountHint.classList.add('hidden'); chosen = false; base = {}; hint.classList.add('hidden'); const result = baseOpenModal.apply(this, arguments); showEntryIcon(); return result; };
  const baseOpenEdit = openTransactionEdit;
  openTransactionEdit = function () { const result = baseOpenEdit.apply(this, arguments); showEntryIcon(); return result; };
  const baseSetKind = setKind;
  setKind = function () { const result = baseSetKind.apply(this, arguments); followText(); return result; };
  showEntryIcon();
});
