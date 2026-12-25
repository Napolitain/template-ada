/*
 * Animated Canvas 2D diagrams for the pages in docs/. No dependencies, no build
 * step, no network: the pages work when opened straight from disk.
 *
 * Put JSON in a <script type="application/json"> inside <section class="diagram">:
 *
 *   nodes   [{ id, label, detail, column, row, kind }]
 *           column and row start at 1. kind: actor, code, gate, store, external.
 *   groups  [{ label, nodes: [id] }]  optional boundary drawn around grid cells.
 *   flows   [{ id, label, steps: [{ from, to, text, blocked }] }]
 *           or { id, label, include: [flow id] } to chain other flows.
 *           blocked: true marks a step that stops the flow.
 *
 * Arrows come from the flow steps, so there is no separate edge list to maintain.
 * Mistakes in the data (unknown ids, shared cells...) are listed on the page.
 */
(() => {
    'use strict';

    const KINDS = {
        actor: 'Person',
        code: 'Code',
        gate: 'Check',
        store: 'Stored state',
        external: 'External',
    };
    const TRAVEL_MS = 1100;
    const READ_MS_PER_CHARACTER = 38;
    const MIN_READ_MS = 1300;
    const FONT = 'system-ui, sans-serif';

    // ---- Data ----------------------------------------------------------------

    function expandFlows(flows) {
        const byId = new Map(flows.map((flow) => [flow.id, flow]));
        return flows.map((flow) => ({
            ...flow,
            steps: flow.include
                ? flow.include.flatMap((id) => byId.get(id)?.steps ?? [])
                : (flow.steps ?? []),
        }));
    }

    function nodeProblems(nodes) {
        const problems = [];
        const ids = new Set();
        const cells = new Set();
        for (const node of nodes) {
            const cell = `${node.column},${node.row}`;
            if (ids.has(node.id)) problems.push(`Node id "${node.id}" is used twice.`);
            if (cells.has(cell)) problems.push(`Two nodes share column,row ${cell}.`);
            if (!Object.hasOwn(KINDS, node.kind))
                problems.push(`Node "${node.id}" has unknown kind "${node.kind}".`);
            if (!(node.column >= 1 && node.row >= 1))
                problems.push(`Node "${node.id}" needs a column and row of 1 or more.`);
            ids.add(node.id);
            cells.add(cell);
        }
        return problems;
    }

    function flowProblems(flows, ids) {
        const flowIds = new Set(flows.map((flow) => flow.id));
        const problems = flows.flatMap((flow) =>
            (flow.include ?? [])
                .filter((id) => !flowIds.has(id))
                .map((id) => `Flow "${flow.id}" includes unknown flow "${id}".`),
        );
        for (const flow of expandFlows(flows)) {
            if (flow.steps.length === 0) problems.push(`Flow "${flow.id}" has no steps.`);
            for (const { from, to } of flow.steps) {
                if (!ids.has(from) || !ids.has(to) || from === to)
                    problems.push(`Flow "${flow.id}" has an invalid step ${from} → ${to}.`);
            }
        }
        return problems;
    }

    function span(values) {
        return [Math.min(...values), Math.max(...values)];
    }

    function groupProblems(groups, nodes) {
        const problems = [];
        for (const group of groups) {
            const members = nodes.filter((node) => group.nodes.includes(node.id));
            if (members.length !== group.nodes.length || members.length === 0) {
                problems.push(`Group "${group.label}" lists an unknown node.`);
                continue;
            }
            const [left, right] = span(members.map((node) => node.column));
            const [top, bottom] = span(members.map((node) => node.row));
            const inside = (node) =>
                node.column >= left &&
                node.column <= right &&
                node.row >= top &&
                node.row <= bottom;
            for (const node of nodes.filter((item) => !members.includes(item) && inside(item)))
                problems.push(`Group "${group.label}" would also surround "${node.id}".`);
        }
        return problems;
    }

    function parse(source) {
        const data = JSON.parse(source);
        const { nodes = [], groups = [], flows = [] } = data;
        if (nodes.length === 0 || flows.length === 0)
            throw new Error('A diagram needs nodes and flows.');
        const problems = [
            ...nodeProblems(nodes),
            ...flowProblems(flows, new Set(nodes.map((node) => node.id))),
            ...groupProblems(groups, nodes),
        ];
        if (problems.length > 0) throw new Error(problems.join('\n'));
        return { nodes, groups, flows: expandFlows(flows) };
    }

    // ---- Geometry ------------------------------------------------------------

    /** Point where the ray from a box's centre towards `target` leaves the box. */
    function boxEdge(box, target, gap) {
        const dx = target.x - box.x;
        const dy = target.y - box.y;
        const scale = Math.min(
            (box.width / 2 + gap) / Math.max(Math.abs(dx), 0.001),
            (box.height / 2 + gap) / Math.max(Math.abs(dy), 0.001),
        );
        return { x: box.x + dx * scale, y: box.y + dy * scale };
    }

    function curvePoint({ start, control, end }, t) {
        const u = 1 - t;
        return {
            x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
            y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
        };
    }

    function crosses(box, from, to) {
        for (let i = 1; i < 40; i += 1) {
            const x = from.x + ((to.x - from.x) * i) / 40;
            const y = from.y + ((to.y - from.y) * i) / 40;
            if (Math.abs(x - box.x) < box.width / 2 && Math.abs(y - box.y) < box.height / 2)
                return true;
        }
        return false;
    }

    /** Straight when possible; bent around boxes in the way or beside a return arrow. */
    function route(from, to, boxes, hasReturn) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy);
        const blocked = boxes.some((box) => box !== from && box !== to && crosses(box, from, to));
        let bend = hasReturn ? from.height * 0.55 : 0;
        if (blocked) bend = Math.abs(dx) > Math.abs(dy) ? from.height * 1.9 : from.width * 1.3;
        const control = {
            x: (from.x + to.x) / 2 + (dy / length) * bend,
            y: (from.y + to.y) / 2 - (dx / length) * bend,
        };
        return { start: boxEdge(from, control, 3), control, end: boxEdge(to, control, 7) };
    }

    function wrap(context, text, width) {
        const lines = [];
        let line = '';
        for (const word of text.split(' ')) {
            const candidate = line ? `${line} ${word}` : word;
            if (line && context.measureText(candidate).width > width) {
                lines.push(line);
                line = word;
            } else {
                line = candidate;
            }
        }
        return [...lines, line];
    }

    // ---- DOM helpers ---------------------------------------------------------

    function element(tag, properties = {}, children = []) {
        const node = Object.assign(document.createElement(tag), properties);
        node.append(...children);
        return node;
    }

    function button(label, onClick) {
        const node = element('button', { type: 'button', textContent: label });
        node.addEventListener('click', onClick);
        return node;
    }

    // ---- Diagram -------------------------------------------------------------

    class Diagram {
        constructor(section, data) {
            this.section = section;
            this.nodes = data.nodes;
            this.groups = data.groups;
            this.flows = data.flows;
            this.labels = new Map(data.nodes.map((node) => [node.id, node.label]));
            this.columns = Math.max(...data.nodes.map((node) => node.column));
            this.rows = Math.max(...data.nodes.map((node) => node.row));
            this.motion = matchMedia('(prefers-reduced-motion: reduce)');
            this.playing = !this.motion.matches;
            this.visible = false;
            this.frame = 0;
            this.lastTime = 0;
            this.selected = null;
            this.build();
            this.selectFlow(0);
            this.observe();
        }

        build() {
            this.canvas = element('canvas');
            this.canvas.setAttribute('role', 'img');
            this.context = this.canvas.getContext('2d');
            this.stage = element('div', { className: 'diagram-stage' }, [this.canvas]);

            this.flowButtons = this.flows.map((flow, index) =>
                button(flow.label, () => this.selectFlow(index)),
            );
            const flowBar = element('div', { className: 'diagram-flows' }, this.flowButtons);
            flowBar.setAttribute('role', 'group');
            flowBar.setAttribute('aria-label', 'Flow');

            this.playButton = button('', () => this.setPlaying(!this.playing));
            this.fullButton = button('Full screen', () => this.toggleFullscreen());
            this.fullButton.hidden = !document.fullscreenEnabled;
            const controls = element('div', { className: 'diagram-controls' }, [
                button('Previous', () => this.stepBy(-1)),
                this.playButton,
                button('Next', () => this.stepBy(1)),
                this.fullButton,
            ]);

            this.caption = element('p', { className: 'diagram-caption' });
            this.detail = element('p', { className: 'diagram-detail' });
            this.detail.setAttribute('aria-live', 'polite');
            this.stepList = element('ol');
            this.section.append(
                element('div', { className: 'diagram-bar' }, [flowBar, controls]),
                this.stage,
                element('div', { className: 'diagram-footer' }, [
                    this.caption,
                    this.detail,
                    this.buildLegend(),
                ]),
                this.buildText(),
            );
            this.setPlaying(this.playing);
        }

        buildLegend() {
            const used = Object.keys(KINDS).filter((kind) =>
                this.nodes.some((node) => node.kind === kind),
            );
            const items = used.map((kind) =>
                element('li', { className: `kind-${kind}`, textContent: KINDS[kind] }),
            );
            return element('ul', { className: 'diagram-legend' }, items);
        }

        /** The same information as text, for screen readers, search and printing. */
        buildText() {
            const components = this.nodes.flatMap((node) => [
                element('dt', { textContent: node.label }),
                element('dd', { textContent: node.detail ?? '' }),
            ]);
            return element('details', { className: 'diagram-text' }, [
                element('summary', { textContent: 'Read this diagram as text' }),
                element('h3', { textContent: 'Steps' }),
                this.stepList,
                element('h3', { textContent: 'Parts' }),
                element('dl', {}, components),
            ]);
        }

        observe() {
            new ResizeObserver(() => this.resize()).observe(this.stage);
            new IntersectionObserver(([entry]) => {
                this.visible = entry.isIntersecting;
                this.schedule();
            }).observe(this.stage);
            matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
                this.readColors();
                this.schedule();
            });
            this.motion.addEventListener('change', () => this.setPlaying(!this.motion.matches));
            document.addEventListener('fullscreenchange', () => {
                const full = document.fullscreenElement === this.section;
                this.fullButton.textContent = full ? 'Exit full screen' : 'Full screen';
            });
            this.canvas.addEventListener('pointermove', (event) => this.pick(event));
            this.canvas.addEventListener('pointerdown', (event) => this.pick(event));
            this.canvas.addEventListener('pointerleave', () => this.showDetail(null));
        }

        // ---- State

        selectFlow(index) {
            this.flow = this.flows[index];
            this.step = 0;
            this.elapsed = 0;
            this.flowNodes = new Set(this.flow.steps.flatMap(({ from, to }) => [from, to]));
            for (const [i, item] of this.flowButtons.entries())
                item.setAttribute('aria-pressed', String(i === index));
            const steps = this.flow.steps.map(({ from, to, text, blocked }) =>
                element('li', {
                    textContent: `${this.labels.get(from)} → ${this.labels.get(to)}${blocked ? ' (stops here)' : ''}: ${text}`,
                }),
            );
            this.stepList.replaceChildren(...steps);
            this.canvas.setAttribute(
                'aria-label',
                `Diagram of the flow "${this.flow.label}". The steps are listed as text below.`,
            );
            this.showStep();
        }

        stepBy(offset) {
            const count = this.flow.steps.length;
            this.step = (this.step + offset + count) % count;
            this.elapsed = 0;
            this.setPlaying(false);
            this.showStep();
        }

        showStep() {
            const { from, to, text, blocked } = this.flow.steps[this.step];
            const title = `${this.step + 1}/${this.flow.steps.length} ${this.labels.get(from)} → ${this.labels.get(to)}`;
            this.caption.replaceChildren(element('strong', { textContent: title }), ` ${text}`);
            this.caption.classList.toggle('is-blocked', Boolean(blocked));
            this.schedule();
        }

        setPlaying(playing) {
            this.playing = playing;
            this.playButton.textContent = playing ? 'Pause' : 'Play';
            // While playing, captions change too often to be announced.
            this.caption.setAttribute('aria-live', playing ? 'off' : 'polite');
            this.schedule();
        }

        toggleFullscreen() {
            const change = document.fullscreenElement
                ? document.exitFullscreen()
                : this.section.requestFullscreen();
            change.catch(() => {
                this.fullButton.hidden = true;
            });
        }

        pick(event) {
            const box = this.boxes?.find(
                ({ x, y, width, height }) =>
                    Math.abs(event.offsetX - x) <= width / 2 &&
                    Math.abs(event.offsetY - y) <= height / 2,
            );
            this.showDetail(box?.node ?? null);
        }

        showDetail(node) {
            if (node === this.selected) return;
            this.selected = node;
            this.canvas.style.cursor = node ? 'help' : '';
            this.detail.textContent = node ? `${node.label}: ${node.detail ?? ''}` : '';
            this.schedule();
        }

        // ---- Layout

        readColors() {
            const style = getComputedStyle(this.section);
            const names = ['surface', 'text', 'muted', 'line', 'accent', 'danger'];
            const read = (name) => style.getPropertyValue(`--${name}`).trim();
            this.colors = Object.fromEntries(names.map((name) => [name, read(name)]));
            this.kindColors = Object.fromEntries(
                Object.keys(KINDS).map((kind) => [kind, read(`kind-${kind}`)]),
            );
        }

        resize() {
            const { clientWidth: width, clientHeight: height } = this.stage;
            if (width === 0 || height === 0) return;
            const ratio = devicePixelRatio || 1;
            this.width = width;
            this.height = height;
            this.canvas.width = Math.round(width * ratio);
            this.canvas.height = Math.round(height * ratio);
            this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
            this.readColors();
            this.layout();
            this.schedule();
        }

        layout() {
            // Portrait screens read top to bottom, so columns become rows.
            const turned = this.height > this.width;
            const across = turned ? this.rows : this.columns;
            const down = turned ? this.columns : this.rows;
            const cell = { width: this.width / across, height: this.height / down };
            const width = Math.min(cell.width * 0.74, 230);
            const height = Math.min(cell.height * 0.5, 92);
            this.fontSize = Math.max(11, Math.min(16, width / 10));
            this.boxes = this.nodes.map((node) => ({
                node,
                x: ((turned ? node.row : node.column) - 0.5) * cell.width,
                y: ((turned ? node.column : node.row) - 0.5) * cell.height,
                width,
                height,
            }));
            this.boxById = new Map(this.boxes.map((box) => [box.node.id, box]));
            this.frames = this.groups.map((group) => this.groupFrame(group, cell));
            this.layoutEdges();
        }

        groupFrame(group, cell) {
            const members = group.nodes.map((id) => this.boxById.get(id));
            const [left, right] = span(members.map((box) => box.x));
            const [top, bottom] = span(members.map((box) => box.y));
            return {
                label: group.label,
                x: left - cell.width / 2 + 6,
                y: top - cell.height / 2 + 6,
                width: right - left + cell.width - 12,
                height: bottom - top + cell.height - 12,
            };
        }

        layoutEdges() {
            const steps = this.flows.flatMap((flow) => flow.steps);
            const keys = new Set(steps.map(({ from, to }) => `${from}>${to}`));
            this.edges = new Map();
            for (const { from, to } of steps) {
                const [start, end] = [this.boxById.get(from), this.boxById.get(to)];
                const hasReturn = keys.has(`${to}>${from}`);
                this.edges.set(`${from}>${to}`, route(start, end, this.boxes, hasReturn));
            }
        }

        // ---- Animation

        schedule() {
            if (this.frame !== 0 || !this.visible) return;
            this.frame = requestAnimationFrame((time) => this.tick(time));
        }

        tick(time) {
            this.frame = 0;
            const delta = this.lastTime ? Math.min(time - this.lastTime, 100) : 0;
            this.lastTime = this.playing && this.visible ? time : 0;
            if (this.playing) this.advance(delta);
            this.draw();
            if (this.playing) this.schedule();
        }

        advance(delta) {
            const { text } = this.flow.steps[this.step];
            const reading = Math.max(MIN_READ_MS, text.length * READ_MS_PER_CHARACTER);
            this.elapsed += delta;
            if (this.elapsed < TRAVEL_MS + reading) return;
            this.elapsed = 0;
            this.step = (this.step + 1) % this.flow.steps.length;
            this.showStep();
        }

        /** 0 to 1 along the current arrow. Paused diagrams show the step completed. */
        progress() {
            if (!this.playing) return 1;
            const t = Math.min(this.elapsed / TRAVEL_MS, 1);
            return t * t * (3 - 2 * t);
        }

        // ---- Drawing

        draw() {
            if (!this.boxes) return;
            this.context.clearRect(0, 0, this.width, this.height);
            for (const frame of this.frames) this.drawFrame(frame);
            this.drawEdges();
            for (const box of this.boxes) this.drawBox(box);
            this.drawStepNumbers();
            this.drawPacket();
        }

        drawFrame({ label, x, y, width, height }) {
            const { context, colors } = this;
            context.save();
            context.setLineDash([6, 5]);
            context.strokeStyle = colors.muted;
            context.lineWidth = 1;
            context.beginPath();
            context.roundRect(x, y, width, height, 14);
            context.stroke();
            context.restore();
            context.fillStyle = colors.muted;
            context.font = `600 ${this.fontSize * 0.88}px ${FONT}`;
            context.textAlign = 'left';
            context.textBaseline = 'top';
            context.fillText(label, x + 12, y + 9, width - 24);
        }

        drawEdges() {
            const active = new Map();
            for (const [index, step] of this.flow.steps.entries()) {
                const key = `${step.from}>${step.to}`;
                const state = { done: index <= this.step, blocked: Boolean(step.blocked) };
                if (!active.get(key)?.done) active.set(key, state);
            }
            for (const [key, edge] of this.edges) if (!active.has(key)) this.drawEdge(edge, null);
            for (const [key, state] of active) this.drawEdge(this.edges.get(key), state);
        }

        drawEdge(edge, state) {
            const { context, colors } = this;
            const strong = state?.blocked ? colors.danger : colors.accent;
            context.save();
            context.globalAlpha = state ? 1 : 0.35;
            context.strokeStyle = state?.done ? strong : colors.line;
            context.fillStyle = context.strokeStyle;
            context.lineWidth = state?.done ? 2.5 : 1.5;
            context.beginPath();
            context.moveTo(edge.start.x, edge.start.y);
            context.quadraticCurveTo(edge.control.x, edge.control.y, edge.end.x, edge.end.y);
            context.stroke();
            this.drawArrowHead(edge);
            context.restore();
        }

        drawArrowHead({ control, end }) {
            const { context } = this;
            const angle = Math.atan2(end.y - control.y, end.x - control.x);
            context.translate(end.x, end.y);
            context.rotate(angle);
            context.beginPath();
            context.moveTo(3, 0);
            context.lineTo(-8, -5);
            context.lineTo(-8, 5);
            context.fill();
        }

        drawBox(box) {
            const { context, colors } = this;
            const { node, x, y, width, height } = box;
            const { to } = this.flow.steps[this.step];
            const arrived = node.id === to && this.progress() === 1;
            const highlighted = arrived || node === this.selected;
            context.save();
            context.globalAlpha = this.flowNodes.has(node.id) ? 1 : 0.4;
            context.fillStyle = colors.surface;
            context.strokeStyle = this.kindColors[node.kind];
            context.lineWidth = highlighted ? 4 : 2;
            if (highlighted) {
                context.shadowColor = this.kindColors[node.kind];
                context.shadowBlur = 18;
            }
            context.beginPath();
            const radius = node.kind === 'actor' ? height / 2 : 10;
            context.roundRect(x - width / 2, y - height / 2, width, height, radius);
            context.fill();
            context.stroke();
            context.shadowBlur = 0;
            this.drawLabel(box);
            context.restore();
        }

        drawLabel({ node, x, y, width }) {
            const { context, colors, fontSize } = this;
            context.fillStyle = colors.text;
            context.font = `600 ${fontSize}px ${FONT}`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            const lines = wrap(context, node.label, width - 16);
            const lineHeight = fontSize * 1.25;
            const top = y - ((lines.length - 1) * lineHeight) / 2;
            for (const [index, line] of lines.entries())
                context.fillText(line, x, top + index * lineHeight, width - 12);
        }

        drawStepNumbers() {
            const numbers = new Map();
            for (const [index, { from, to }] of this.flow.steps.entries()) {
                const key = `${from}>${to}`;
                numbers.set(key, [...(numbers.get(key) ?? []), index + 1]);
            }
            const { context, colors } = this;
            context.font = `600 ${this.fontSize * 0.8}px ${FONT}`;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            for (const [key, steps] of numbers) {
                const label = steps.join(', ');
                const { x, y } = curvePoint(this.edges.get(key), 0.5);
                const width = context.measureText(label).width + 10;
                const height = this.fontSize * 1.2;
                context.fillStyle = colors.surface;
                context.beginPath();
                context.roundRect(x - width / 2, y - height / 2, width, height, height / 2);
                context.fill();
                context.fillStyle = steps.includes(this.step + 1) ? colors.text : colors.muted;
                context.fillText(label, x, y);
            }
        }

        drawPacket() {
            const progress = this.progress();
            if (progress === 1) return;
            const { context, colors } = this;
            const { from, to, blocked } = this.flow.steps[this.step];
            const edge = this.edges.get(`${from}>${to}`);
            context.save();
            context.fillStyle = blocked ? colors.danger : colors.accent;
            for (let i = 6; i >= 0; i -= 1) {
                const { x, y } = curvePoint(edge, Math.max(0, progress - i * 0.035));
                context.globalAlpha = 1 - i * 0.14;
                context.beginPath();
                context.arc(x, y, 7 - i * 0.7, 0, Math.PI * 2);
                context.fill();
            }
            context.restore();
        }
    }

    for (const section of document.querySelectorAll('section.diagram')) {
        try {
            const source = section.querySelector('script[type="application/json"]');
            new Diagram(section, parse(source?.textContent ?? ''));
        } catch (error) {
            const message = element('p', {
                className: 'diagram-error',
                textContent: `This diagram's data needs fixing:\n${error.message}`,
            });
            message.setAttribute('role', 'alert');
            section.append(message);
        }
    }
})();
