/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Tadej Satler <tadej.satler@gmail.com>
 *
 * Volume Tools — landing page (`index.html`) linking to one page per tool. Each tool runs in
 * its own document, so the two never share a plugin instance or a scene.
 *
 * Start:  npm run dev -- -e volume-tools
 * Serve:  http-server -p 1338 -g
 * Open:   http://localhost:1338/build/examples/volume-tools/
 *         (a tool page also takes ?url=<map.mrc> to load a volume right away)
 */
import '../../mol-plugin-ui/skin/light.scss';
import './index.html';
import './tool.html';
