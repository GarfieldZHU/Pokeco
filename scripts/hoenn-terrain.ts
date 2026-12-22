// Authored reef guide positions in the Emerald regional sheet's cell plane.
// Small local placement adjustments are checked against the composed terrain
// and every visible surface route during baking. Values are original atlas
// approximations based on the ORAS geographic relationships.
export const hoennTerrainRevision = 3;

export type ReefGuide = readonly [x: number, y: number, radius: number];

export const hoennReefGuides: ReadonlyArray<{
  name: string;
  minimum: number;
  rocks: readonly ReefGuide[];
}> = [
  { name: '105 Island Cave approaches', minimum: 6, rocks: [
    [88, 397, 1.5], [83, 402, 1.2], [79, 406, 1.4], [75, 410, 1.1],
    [91, 419, 1.4], [89, 444, 1.3], [95, 449, 1.5], [116, 420, 1.6],
    [118, 450, 1.25], [111, 459, 1.15],
  ] },
  { name: '106–107 Dewford shores', minimum: 5, rocks: [
    [153, 460, 1.2], [161, 458, 1.5], [167, 462, 1.15], [157, 482, 1.4],
    [166, 484, 1.25], [229, 490, 1.5], [233, 485, 1.15],
  ] },
  { name: '108–109 Sea Mauville and Slateport', minimum: 7, rocks: [
    [248, 455, 1.2], [266, 445, 1.45], [274, 451, 1.2], [278, 477, 1.6],
    [305, 478, 1.4], [329, 448, 1.25], [337, 443, 1.45],
    [332, 398, 1.5], [375, 404, 1.2], [380, 391, 1.4],
  ] },
  { name: '122 Mount Pyre eastern closure', minimum: 8, rocks: [
    [568, 244, 1.3], [573, 245, 1.55], [578, 244, 1.3], [583, 245, 1.6],
    [588, 244, 1.3], [593, 245, 1.4], [597, 244, 1.25],
    [558, 269, 1.15], [563, 269, 1.5], [568, 267, 1.25], [573, 265, 1.2],
  ] },
  { name: '124–125 northeast shelves', minimum: 7, rocks: [
    [665, 216, 1.3], [666, 238, 1.25], [680, 216, 1.5], [685, 240, 1.3],
    [720, 211, 1.4], [735, 220, 1.2], [735, 241, 1.3],
    [782, 202, 1.4], [788, 198, 1.3], [790, 205, 1.25],
  ] },
  { name: '126 crater clearance', minimum: 4, rocks: [
    [629, 324, 1.25], [629, 331, 1.25], [632, 336, 1.45],
    [671, 362, 1.35], [675, 359, 1.2], [680, 361, 1.1],
  ] },
  { name: '127 island channels', minimum: 7, rocks: [
    [728, 268, 1.5], [728, 281, 1.25], [724, 295, 1.5], [725, 308, 1.2],
    [753, 260, 1.3], [775, 260, 1.25], [781, 257, 1.2],
    [791, 275, 1.25], [809, 302, 1.3], [806, 333, 1.5],
  ] },
  { name: '128 Ever Grande entry', minimum: 6, rocks: [
    [739, 347, 1.25], [749, 365, 1.3], [757, 390, 1.35],
    [807, 397, 1.45], [809, 415, 1.4], [824, 415, 1.25],
    [820, 397, 1.3], [847, 395, 1.35], [851, 390, 1.3], [849, 405, 1.45],
  ] },
  { name: '129–131 southern islands', minimum: 7, rocks: [
    [758, 432, 1.55], [742, 440, 1.2], [730, 422, 1.35], [725, 455, 1.25],
    [700, 424, 1.4], [697, 457, 1.2], [665, 452, 1.35],
    [625, 465, 1.4], [592, 436, 1.2], [588, 452, 1.55], [592, 415, 1.3],
  ] },
  { name: '132–134 westbound current margins', minimum: 5, rocks: [
    [516, 454, 1.15], [509, 464, 1.3], [482, 464, 1.4], [470, 460, 1.2],
    [435, 462, 1.35], [462, 468, 1.3], [421, 455, 1.4], [394, 465, 1.2],
  ] },
];
