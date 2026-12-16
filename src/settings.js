/* Default settings, colour/font themes and paper sizes. Lengths are inches unless noted (pt = points). */
(function (G) {
  'use strict';

  const defaults = {
    // tree
    generations: 6, direction: 'up', missing: 'hide',
    // colours
    femaleFill: '#f4d3d8', maleFill: '#cfdff0', unknownFill: '#ebe5d6',
    bgColor: '#faf6ec', outlineAuto: true, outlineColor: '#6b5b4b',
    lineColor: '#8c7355', nameColor: '#2c2118', infoColor: '#5c4c3c',
    labelFill: '#6b4f33', labelText: '#fbf3e1',
    bands: true, bandColor: '#f3ecdb', rootHighlight: true, rootAccent: '#c58b1d',
    // boxes
    boxW: 1.9, boxH: 1.05, radius: 7, boxLine: 1.25, boxStyle: 'solid', shadow: 1.5, nameBand: false,
    hGap: 0.14, rowGap: 0.5, shrink: 0, rotateGens: 0, rotW: 0.72, rotH: 2.5,
    // connecting lines
    lineW: 1.5, lineStyle: 'solid', lineShape: 'rounded', marriage: true,
    // fonts
    nameFont: 'playfair', nameStyle: 'bold', nameSize: 11.5,
    infoFont: 'lato', infoStyle: 'regular', infoSize: 7.8,
    labelFont: 'cinzel', labelStyle: 'bold', labelSize: 10,
    // box contents
    showBirth: true, showDeath: true, showPlaces: true, fallbackEvents: true,
    infoLayout: 'stacked', eventMarks: 'abbr', nameFormat: 'first-last', middleInitials: false,
    dateFormat: 'dmy', placeFormat: 'state', hideLiving: false,
    // generation labels
    showLabels: true, labelW: 1.45, rootLabel: 'Self', labelKind: 'ordinal', labelGenNum: false,
    // title
    showTitle: true, title: 'Ancestors of {name}', subtitle: '{people} ancestors · {gens} generations', titleSize: 30,
    // page
    pageMode: 'auto', paper: 'tabloid', orient: 'landscape', customW: 24, customH: 36, margin: 0.6, tileAcross: 3,
    frame: true, frameStyle: 'double', frameW: 1.5, frameColor: '#b79a63',
    theme: 'heritage'
  };

  // Each theme overrides a subset of the settings above.
  const themes = {
    heritage: { label: 'Heritage (parchment & gold)' },     // = defaults
    pastel: {
      label: 'Classic pastel',
      femaleFill: '#ffd9e3', maleFill: '#d4e8ff', unknownFill: '#eeeeee', bgColor: '#ffffff', outlineAuto: true,
      lineColor: '#9aa5b1', nameColor: '#243447', infoColor: '#5b6b7b', labelFill: '#2f4b6e', labelText: '#ffffff',
      bands: false, bandColor: '#f4f7fb', rootAccent: '#f0a202',
      nameFont: 'montserrat', nameStyle: 'bold', nameSize: 10.5, infoFont: 'lato', infoStyle: 'regular', labelFont: 'montserrat', labelStyle: 'bold', labelSize: 9.5,
      radius: 10, boxLine: 1, shadow: 0, nameBand: false, lineShape: 'rounded', lineW: 1.25, frame: false, frameColor: '#9aa5b1', frameStyle: 'solid'
    },
    modern: {
      label: 'Modern slate',
      femaleFill: '#f5b5c8', maleFill: '#a9cdf0', unknownFill: '#dfe3e8', bgColor: '#f2f4f7', outlineAuto: true,
      lineColor: '#6f7b88', nameColor: '#1b2733', infoColor: '#4d5b69', labelFill: '#1f2d3d', labelText: '#ffffff',
      bands: true, bandColor: '#e9edf2', rootAccent: '#e0457b',
      nameFont: 'raleway', nameStyle: 'bold', nameSize: 10.5, infoFont: 'raleway', infoStyle: 'regular', infoSize: 7.6, labelFont: 'raleway', labelStyle: 'bold', labelSize: 9.5,
      radius: 4, boxLine: 0.75, shadow: 2.5, nameBand: true, lineShape: 'elbow', lineW: 1.25, frame: false, frameStyle: 'solid', frameColor: '#6f7b88'
    },
    midnight: {
      label: 'Midnight & gold',
      femaleFill: '#6b2f57', maleFill: '#264a78', unknownFill: '#3b4354', bgColor: '#0e1a2c', outlineAuto: true,
      lineColor: '#8093b3', nameColor: '#f6efe2', infoColor: '#c3cbd9', labelFill: '#d6ab4e', labelText: '#1a2233',
      bands: true, bandColor: '#122338', rootAccent: '#ffd166',
      nameFont: 'cormorant', nameStyle: 'bold', nameSize: 12.5, infoFont: 'lato', infoStyle: 'regular', infoSize: 7.6, labelFont: 'cinzel', labelStyle: 'bold', labelSize: 10,
      radius: 8, boxLine: 1, shadow: 0, nameBand: false, lineShape: 'curved', lineW: 1.4, frame: true, frameStyle: 'double', frameColor: '#d6ab4e'
    },
    botanical: {
      label: 'Botanical',
      femaleFill: '#f6d4cf', maleFill: '#d2e4cf', unknownFill: '#e9e7da', bgColor: '#f5f8ef', outlineAuto: true,
      lineColor: '#778c68', nameColor: '#27381f', infoColor: '#4f624a', labelFill: '#47663f', labelText: '#f6faee',
      bands: true, bandColor: '#ebf1e0', rootAccent: '#b9822a',
      nameFont: 'ebgaramond', nameStyle: 'bold', nameSize: 12.5, infoFont: 'ebgaramond', infoStyle: 'italic', infoSize: 8.6, labelFont: 'ebgaramond', labelStyle: 'bold', labelSize: 11,
      radius: 14, boxLine: 1.25, shadow: 0, nameBand: false, lineShape: 'curved', lineW: 1.5, frame: true, frameStyle: 'solid', frameColor: '#8aa17b'
    },
    typewriter: {
      label: 'Typewriter (dashed)',
      femaleFill: '#ecd3c6', maleFill: '#d0d6c3', unknownFill: '#e6dfcc', bgColor: '#f1e9d4', outlineAuto: false, outlineColor: '#3b3328',
      lineColor: '#3b3328', nameColor: '#231e17', infoColor: '#4a4234', labelFill: '#3b3328', labelText: '#f1e9d4',
      bands: false, bandColor: '#ebe2c9', rootAccent: '#a4301f',
      nameFont: 'specialelite', nameStyle: 'regular', nameSize: 10.5, infoFont: 'specialelite', infoStyle: 'regular', infoSize: 7, labelFont: 'specialelite', labelStyle: 'regular', labelSize: 9.5,
      radius: 2, boxLine: 1.25, boxStyle: 'dashed', shadow: 0, nameBand: false, lineShape: 'elbow', lineW: 1.25, lineStyle: 'dashed', frame: true, frameStyle: 'dashed', frameColor: '#3b3328'
    }
  };

  // width, height in inches (portrait), label
  const paper = {
    letter: [8.5, 11, 'Letter  8.5 × 11 in'],
    legal: [8.5, 14, 'Legal  8.5 × 14 in'],
    tabloid: [11, 17, 'Tabloid  11 × 17 in'],
    a4: [8.268, 11.693, 'A4  210 × 297 mm'],
    a3: [11.693, 16.535, 'A3  297 × 420 mm'],
    a2: [16.535, 23.386, 'A2  420 × 594 mm'],
    a1: [23.386, 33.110, 'A1  594 × 841 mm'],
    a0: [33.110, 46.811, 'A0  841 × 1189 mm'],
    p1824: [18, 24, 'Poster  18 × 24 in'],
    p2436: [24, 36, 'Poster  24 × 36 in'],
    p3648: [36, 48, 'Poster  36 × 48 in'],
    custom: [0, 0, 'Custom size…']
  };

  G.settings = { defaults, themes, paper };
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
