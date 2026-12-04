import { parseDefinition } from "./definition";

// USB IDs, matrix positions, and controls from Cerakey’s published ZEN75.JSON.
// https://drive.google.com/file/d/11W_VxQ6CNzMBq3MlwxgEIBDZpndku19R/view
export const zen75 = parseDefinition({
  name: "ZEN75", vendorId: 0x36b0, productId: 0x3118, matrix: { rows: 6, cols: 16 },
  keycodes: ["qmk_lighting"],
  customKeycodes: ["2.4G", "BLE1", "BLE2", "BLE3", "USB", "BAT", "WLO", "SIX_N", "TEST", "KbPrSlp", "KbdSecS", "IOS_SIRI", "RTOG", "QK_DEB"].map(name => ({ name })),
  layouts: { keymap: [
    [{"c": "#777777"}, "0,0", {"c": "#cccccc"}, "0,1", "0,2", "0,3", "0,4", "0,5", "0,6", "0,7", "0,8", "0,9", "0,10", "0,11", "0,12", "0,13", "0,14", {"x": 0.25}, "0,15"],
    [{"c": "#aaaaaa"}, "1,0", "1,1", "1,2", "1,3", "1,4", "1,5", "1,6", "1,7", "1,8", "1,9", "1,10", "1,11", "1,12", {"c": "#cccccc"}, {"w": 2.0}, "1,13", {"x": 0.25}, "1,14"],
    [{"c": "#cccccc"}, {"w": 1.5}, "2,0", {"c": "#aaaaaa"}, "2,1", "2,2", "2,3", "2,4", "2,5", "2,6", "2,7", "2,8", "2,9", "2,10", "2,11", "2,12", {"w": 1.5}, "2,13", {"c": "#cccccc"}, {"x": 0.25}, "3,14"],
    [{"c": "#cccccc"}, {"w": 1.75}, "3,0", {"c": "#aaaaaa"}, "3,1", "3,2", "3,3", "3,4", "3,5", "3,6", "3,7", "3,8", "3,9", "3,10", "3,11", {"c": "#777777"}, {"w": 2.25}, "3,13", {"c": "#cccccc"}, {"x": 0.25}, "3,15"],
    [{"c": "#cccccc"}, {"w": 2.25}, "4,0", {"c": "#aaaaaa"}, "4,2", "4,3", "4,4", "4,5", "4,6", "4,7", "4,8", "4,9", "4,10", "4,11", {"c": "#cccccc"}, {"w": 2.0}, "4,13", {"c": "#777777"}, "4,14", {"c": "#cccccc"}, "2,14"],
    [{"c": "#cccccc"}, {"w": 1.25}, "5,0", {"w": 1.25}, "5,1", {"w": 1.25}, "5,2", {"c": "#aaaaaa"}, {"w": 6.25}, "5,5", {"c": "#cccccc"}, "5,9", "5,10", "5,12", {"c": "#777777"}, {"x": 0.25}, "5,13", "5,14", "5,15"],
  ] },
  menus: [
    {"label": "Brightness", "type": "range", "options": [0, 128], "content": ["id_qmk_rgb_matrix_brightness", 3, 1]},
    { label: "Effect", type: "dropdown", content: ["id_qmk_rgb_matrix_effect", 3, 2], options: [
      ["ALL RGB OFF", 0], ["solid_color", 1], ["alphas_mods", 2], ["gradient_up_down", 3], ["gradient_left_right", 4],
      ["breathing", 5], ["band_sat", 6], ["band_val", 7], ["band_pinwheel_sat", 8], ["band_pinwheel_val", 9],
      ["band_spiral_sat", 10], ["band_spiral_val", 11], ["cycle_all", 12], ["cycle_left_right", 13], ["cycle_up_down", 14],
      ["cycle_out_in", 15], ["cycle_out_in_dual", 16], ["rainbow_moving_chevron", 17], ["cycle_pinwheel", 18], ["cycle_spiral", 19],
      ["dual_beacon", 20], ["rainbow_beacon", 21], ["rainbow_pinwheels", 22], ["flower_blooming", 23], ["raindrops", 24],
      ["jellybean_raindrops", 25], ["hue_breathing", 26], ["hue_pendulum", 27], ["hue_wave", 28], ["pixel_flow", 29],
      ["digital_rain", 30], ["solid_reactive", 31], ["solid_reactive_wide", 32], ["solid_reactive_multiwide", 33], ["solid_reactive_cross", 34],
      ["solid_reactive_multicross", 35], ["solid_reactive_nexus", 36], ["solid_reactive_multinexus", 37], ["splash", 38], ["multisplash", 39],
      ["solid_splash", 40], ["solid_multisplash", 41], ["starlight", 42], ["starlight_dual_hue", 43], ["starlight_dual_sat", 44],
      ["riverflow", 45],
    ] },
    {"showIf": "{id_qmk_rgb_matrix_effect} != 0", "label": "Effect Speed", "type": "range", "options": [0, 255], "content": ["id_qmk_rgb_matrix_effect_speed", 3, 3]},
    {"showIf": "{id_qmk_rgb_matrix_effect} != 0 && {id_qmk_rgb_matrix_effect} != 24 && {id_qmk_rgb_matrix_effect} != 28 && {id_qmk_rgb_matrix_effect} != 29 && {id_qmk_rgb_matrix_effect} != 32", "label": "Color", "type": "color", "content": ["id_qmk_rgb_matrix_color", 3, 4]},
  ],
});
