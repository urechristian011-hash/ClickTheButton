/*
 * AMONG C - an Among Us clone written in plain, freestanding C.
 *
 * Compiled to WebAssembly with clang (no libc!). Everything lives here:
 * the ship map, collision, pathfinding, crewmate/impostor AI, tasks and
 * mini-games, kills, vents, sabotage, meetings, voting, a bitmap font and
 * a software renderer that draws every pixel into a 640x360 framebuffer.
 * The host page only blits the framebuffer and forwards keyboard/mouse.
 *
 * ONLINE VERSION (The Big Button): several people can play in one match. The simulation is deterministic and
 * advances in fixed 1/60 s steps (step()); the page feeds every human's keys/events into it in lockstep.
 * Anything that only affects ONE screen (minigames, chat typing, the map, the "you were killed" splash) lives in
 * ui_frame() and never touches the simulation or its random numbers; it reaches the sim only through events.
 */

#define EXPORT(n) __attribute__((export_name(n)))
typedef unsigned int u32;
typedef unsigned char u8;
typedef short i16;

void *memset(void *d, int c, unsigned long n) { u8 *p = d; while (n--) *p++ = (u8)c; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { u8 *p = d; const u8 *q = s; while (n--) *p++ = *q++; return d; }

/* ------------------------------------------------------------------ math */
static float fsq(float x) { return __builtin_sqrtf(x); }
static float fab(float x) { return x < 0 ? -x : x; }
static float fsin(float x) {
    const float PI = 3.14159265f, TP = 6.2831853f;
    x = x - TP * (float)(int)(x / TP);
    if (x < -PI) x += TP;
    if (x > PI) x -= TP;
    return 1.27323954f * x - 0.405284735f * x * fab(x);
}
static int imin(int a, int b) { return a < b ? a : b; }
static int imax(int a, int b) { return a > b ? a : b; }
static int fdiv(int a, int b) { return a >= 0 ? a / b : -((-a + b - 1) / b); }

static u32 lrs = 88172645u; /* local-only RNG (minigame layouts): never touches the simulation's stream */
static u32 lrnd(void) { lrs ^= lrs << 13; lrs ^= lrs >> 17; lrs ^= lrs << 5; return lrs; }
static int lrndi(int n) { return n <= 0 ? 0 : (int)(lrnd() % (u32)n); }
static u32 rs = 2463534242u;
static u32 rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs; }
static int rndi(int n) { return n <= 0 ? 0 : (int)(rnd() % (u32)n); }
static float rndf(void) { return (float)(rnd() & 0xFFFFFF) / 16777216.0f; }

/* ------------------------------------------------------------- framebuffer */
#define W 640
#define H 360
static u32 fb[W * H];
#define RGB(r, g, b) (0xFF000000u | ((u32)(b) << 16) | ((u32)(g) << 8) | (u32)(r))

static u32 shade(u32 c, int k) { /* k: 0..256 */
    u32 r = ((c & 255) * k) >> 8, g = (((c >> 8) & 255) * k) >> 8, b = (((c >> 16) & 255) * k) >> 8;
    return RGB(r, g, b);
}
static u32 mix(u32 a, u32 b, int t) { /* t: 0..256 */
    int it = 256 - t;
    u32 r = ((a & 255) * it + (b & 255) * t) >> 8;
    u32 g = (((a >> 8) & 255) * it + ((b >> 8) & 255) * t) >> 8;
    u32 bl = (((a >> 16) & 255) * it + ((b >> 16) & 255) * t) >> 8;
    return RGB(r, g, bl);
}
static void pset(int x, int y, u32 c) { if ((unsigned)x < W && (unsigned)y < H) fb[y * W + x] = c; }
static void pblend(int x, int y, u32 c, int a) { if ((unsigned)x < W && (unsigned)y < H) fb[y * W + x] = mix(fb[y * W + x], c, a); }
static void frect(int x, int y, int w, int h, u32 c) {
    int x0 = imax(x, 0), y0 = imax(y, 0), x1 = imin(x + w, W), y1 = imin(y + h, H);
    for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) fb[j * W + i] = c;
}
static void brect(int x, int y, int w, int h, u32 c, int a) {
    int x0 = imax(x, 0), y0 = imax(y, 0), x1 = imin(x + w, W), y1 = imin(y + h, H);
    for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) fb[j * W + i] = mix(fb[j * W + i], c, a);
}
static void orect(int x, int y, int w, int h, u32 c) {
    frect(x, y, w, 1, c); frect(x, y + h - 1, w, 1, c); frect(x, y, 1, h, c); frect(x + w - 1, y, 1, h, c);
}
static void fcircle(int cx, int cy, int r, u32 c) {
    for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) if (i * i + j * j <= r * r) pset(cx + i, cy + j, c);
}
static void dline(int x0, int y0, int x1, int y1, u32 c, int th) {
    int dx = x1 - x0, dy = y1 - y0;
    int n = imax(dx < 0 ? -dx : dx, dy < 0 ? -dy : dy);
    if (n == 0) n = 1;
    for (int i = 0; i <= n; i++) {
        int x = x0 + dx * i / n, y = y0 + dy * i / n;
        frect(x - th / 2, y - th / 2, th, th, c);
    }
}
static void clear(u32 c) { for (int i = 0; i < W * H; i++) fb[i] = c; }

/* ------------------------------------------------------------- bitmap font */
static const u8 font[64][5] = {
    {0,0,0,0,0},{0,0,0x5F,0,0},{0,7,0,7,0},{0x14,0x7F,0x14,0x7F,0x14},{0x24,0x2A,0x7F,0x2A,0x12},
    {0x23,0x13,0x08,0x64,0x62},{0x36,0x49,0x56,0x20,0x50},{0,0,7,0,0},{0,0x1C,0x22,0x41,0},
    {0,0x41,0x22,0x1C,0},{0x2A,0x1C,0x7F,0x1C,0x2A},{8,8,0x3E,8,8},{0,0x50,0x30,0,0},{8,8,8,8,8},
    {0,0x60,0x60,0,0},{0x20,0x10,8,4,2},
    {0x3E,0x51,0x49,0x45,0x3E},{0,0x42,0x7F,0x40,0},{0x42,0x61,0x51,0x49,0x46},{0x21,0x41,0x45,0x4B,0x31},
    {0x18,0x14,0x12,0x7F,0x10},{0x27,0x45,0x45,0x45,0x39},{0x3C,0x4A,0x49,0x49,0x30},{0x01,0x71,0x09,0x05,0x03},
    {0x36,0x49,0x49,0x49,0x36},{0x06,0x49,0x49,0x29,0x1E},
    {0,0x36,0x36,0,0},{0,0x56,0x36,0,0},{8,0x14,0x22,0x41,0},{0x14,0x14,0x14,0x14,0x14},{0,0x41,0x22,0x14,8},
    {0x02,0x01,0x51,0x09,0x06},{0x32,0x49,0x79,0x41,0x3E},
    {0x7E,0x11,0x11,0x11,0x7E},{0x7F,0x49,0x49,0x49,0x36},{0x3E,0x41,0x41,0x41,0x22},{0x7F,0x41,0x41,0x22,0x1C},
    {0x7F,0x49,0x49,0x49,0x41},{0x7F,0x09,0x09,0x09,0x01},{0x3E,0x41,0x49,0x49,0x7A},{0x7F,0x08,0x08,0x08,0x7F},
    {0,0x41,0x7F,0x41,0},{0x20,0x40,0x41,0x3F,0x01},{0x7F,0x08,0x14,0x22,0x41},{0x7F,0x40,0x40,0x40,0x40},
    {0x7F,0x02,0x0C,0x02,0x7F},{0x7F,0x04,0x08,0x10,0x7F},{0x3E,0x41,0x41,0x41,0x3E},{0x7F,0x09,0x09,0x09,0x06},
    {0x3E,0x41,0x51,0x21,0x5E},{0x7F,0x09,0x19,0x29,0x46},{0x46,0x49,0x49,0x49,0x31},{0x01,0x01,0x7F,0x01,0x01},
    {0x3F,0x40,0x40,0x40,0x3F},{0x1F,0x20,0x40,0x20,0x1F},{0x3F,0x40,0x38,0x40,0x3F},{0x63,0x14,0x08,0x14,0x63},
    {0x07,0x08,0x70,0x08,0x07},{0x61,0x51,0x49,0x45,0x43},
    {0,0x7F,0x41,0x41,0},{2,4,8,0x10,0x20},{0,0x41,0x41,0x7F,0},{4,2,1,2,4},{0x40,0x40,0x40,0x40,0x40}};

static int slen(const char *s) { int n = 0; while (s[n]) n++; return n; }
static void dchar(int x, int y, char ch, int s, u32 c) {
    if (ch >= 'a' && ch <= 'z') ch -= 32;
    if (ch < 32 || ch > 95) ch = '?';
    const u8 *g = font[ch - 32];
    for (int cx = 0; cx < 5; cx++)
        for (int cy = 0; cy < 7; cy++)
            if (g[cx] & (1 << cy)) frect(x + cx * s, y + cy * s, s, s, c);
}
static int text(int x, int y, const char *t, int s, u32 c) {
    int x0 = x;
    for (; *t; t++) { dchar(x, y, *t, s, c); x += 6 * s; }
    return x - x0;
}
static int twidth(const char *t, int s) { return slen(t) * 6 * s - s; }
static void texto(int x, int y, const char *t, int s, u32 c) {
    u32 k = RGB(0, 0, 0);
    text(x - s, y, t, s, k); text(x + s, y, t, s, k); text(x, y - s, t, s, k); text(x, y + s, t, s, k);
    text(x, y, t, s, c);
}
static void textc(int cx, int y, const char *t, int s, u32 c) { texto(cx - twidth(t, s) / 2, y, t, s, c); }

/* simple string builder */
static char sb[96];
static void sclr(void) { sb[0] = 0; }
static void sadd(const char *s) { int n = slen(sb); while (*s && n < 94) sb[n++] = *s++; sb[n] = 0; }
static void saddi(int v) {
    char t[12]; int n = 0;
    if (v < 0) { sadd("-"); v = -v; }
    do { t[n++] = (char)('0' + v % 10); v /= 10; } while (v);
    char r[12]; for (int i = 0; i < n; i++) r[i] = t[n - 1 - i]; r[n] = 0;
    sadd(r);
}
static void scpy(char *d, const char *s, int max) { int n = 0; while (s[n] && n < max - 1) { d[n] = s[n]; n++; } d[n] = 0; }

/* ------------------------------------------------------------------- map */
#define MW 96
#define MH 60
#define TS 16
static u8 walk[MH][MW];
static signed char roomAt[MH][MW];

typedef struct { const char *name; int x, y, w, h; u32 floor; } Room;
static const Room rooms[] = {
    {"CAFETERIA", 38, 4, 20, 12, RGB(120, 128, 140)},  {"WEAPONS", 66, 5, 12, 9, RGB(110, 120, 132)},
    {"O2", 64, 19, 9, 7, RGB(96, 140, 140)},          {"NAVIGATION", 82, 19, 11, 11, RGB(100, 116, 150)},
    {"SHIELDS", 66, 40, 12, 9, RGB(118, 118, 138)},     {"COMMS", 52, 48, 11, 8, RGB(112, 112, 124)},
    {"STORAGE", 38, 38, 14, 13, RGB(132, 118, 96)},     {"ADMIN", 56, 28, 11, 8, RGB(104, 132, 110)},
    {"ELECTRICAL", 26, 36, 10, 9, RGB(110, 106, 92)},   {"LOWER ENGINE", 6, 38, 12, 10, RGB(130, 104, 100)},
    {"UPPER ENGINE", 6, 6, 12, 10, RGB(130, 104, 100)}, {"REACTOR", 1, 22, 9, 12, RGB(96, 120, 150)},
    {"SECURITY", 18, 22, 8, 8, RGB(104, 110, 128)},     {"MEDBAY", 26, 18, 9, 9, RGB(110, 140, 150)},
};
#define NROOMS 14
static const int corr[][4] = {
    {18, 9, 20, 3}, {29, 12, 3, 6}, {58, 8, 8, 3},   {70, 14, 3, 26}, {73, 24, 9, 3}, {62, 46, 4, 4},
    {46, 16, 4, 22}, {50, 30, 6, 3}, {36, 41, 2, 3}, {18, 46, 20, 3}, {10, 16, 3, 22}, {13, 25, 5, 3},
};
#define NCORR 12

enum { MG_WIRES, MG_SEQ, MG_HOLD, MG_CARD };
typedef struct { int tx, ty, type, room; const char *name; } Station;
static const Station st[] = {
    {40, 5, MG_WIRES, 0, "FIX WIRING"},       {56, 14, MG_HOLD, 0, "EMPTY GARBAGE"},
    {74, 7, MG_HOLD, 1, "CLEAR ASTEROIDS"},   {65, 22, MG_HOLD, 2, "CLEAN O2 FILTER"},
    {90, 24, MG_CARD, 3, "CHART COURSE"},     {74, 45, MG_SEQ, 4, "PRIME SHIELDS"},
    {57, 54, MG_HOLD, 5, "DOWNLOAD DATA"},    {40, 49, MG_HOLD, 6, "FUEL ENGINES"},
    {62, 29, MG_CARD, 7, "SWIPE CARD"},       {30, 37, MG_WIRES, 8, "FIX WIRING"},
    {8, 44, MG_SEQ, 9, "ALIGN OUTPUT"},       {8, 8, MG_SEQ, 10, "ALIGN OUTPUT"},
    {3, 27, MG_SEQ, 11, "UNLOCK MANIFOLDS"},  {22, 23, MG_WIRES, 12, "FIX WIRING"},
    {30, 22, MG_HOLD, 13, "SUBMIT SCAN"},     {65, 33, MG_HOLD, 7, "UPLOAD DATA"},
};
#define NST 16
#define BTN_X (48 * TS + 8)
#define BTN_Y (10 * TS + 8)
#define LIGHT_X (34 * TS + 8)
#define LIGHT_Y (40 * TS + 8)

static const int vents[][3] = { /* tx, ty, group */
    {14, 12, 0}, {5, 30, 0}, {14, 44, 0}, {32, 25, 1}, {24, 28, 1}, {27, 43, 1},
    {52, 6, 2},  {58, 34, 2}, {50, 44, 2}, {76, 11, 3}, {85, 27, 3}, {76, 47, 3},
};
#define NVENT 12

typedef struct { int x, y, type; } Prop;
static const Prop props[] = {
    {44 * TS + 8, 9 * TS + 9, 0},  {52 * TS + 8, 9 * TS + 9, 0},
    {28 * TS + 8, 19 * TS + 10, 1}, {31 * TS + 8, 19 * TS + 10, 1},
    {5 * TS + 8, 27 * TS + 8, 2},
    {10 * TS + 8, 10 * TS + 8, 3}, {10 * TS + 8, 44 * TS + 8, 3},
    {41 * TS + 8, 41 * TS + 8, 4}, {44 * TS + 8, 45 * TS + 8, 4}, {46 * TS + 8, 40 * TS + 8, 4},
    {67 * TS + 8, 21 * TS + 8, 5}, {70 * TS + 8, 23 * TS + 8, 5},
    {59 * TS + 8, 31 * TS + 8, 6},
    {85 * TS + 8, 22 * TS + 8, 7}, {89 * TS + 8, 29 * TS + 8, 7}, {55 * TS + 8, 51 * TS + 8, 7},
};
#define NPROP ((int)(sizeof(props) / sizeof(props[0])))

static void build_map(void) {
    memset(walk, 0, sizeof(walk));
    memset(roomAt, -1, sizeof(roomAt));
    for (int c = 0; c < NCORR; c++)
        for (int y = corr[c][1]; y < corr[c][1] + corr[c][3]; y++)
            for (int x = corr[c][0]; x < corr[c][0] + corr[c][2]; x++) walk[y][x] = 1;
    for (int r = 0; r < NROOMS; r++)
        for (int y = rooms[r].y; y < rooms[r].y + rooms[r].h; y++)
            for (int x = rooms[r].x; x < rooms[r].x + rooms[r].w; x++) { walk[y][x] = 1; roomAt[y][x] = (signed char)r; }
}
static int twalk(int tx, int ty) { return tx >= 0 && ty >= 0 && tx < MW && ty < MH && walk[ty][tx]; }
static int pwalk(float x, float y) { if (x < 0 || y < 0) return 0; return twalk((int)(x / TS), (int)(y / TS)); }
static int can_stand(float x, float y) {
    return pwalk(x - 5, y - 3) && pwalk(x + 5, y - 3) && pwalk(x - 5, y + 2) && pwalk(x + 5, y + 2);
}
static const char *room_name(float x, float y) {
    int tx = (int)(x / TS), ty = (int)(y / TS);
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH || roomAt[ty][tx] < 0) return "HALLWAY";
    return rooms[(int)roomAt[ty][tx]].name;
}
static int los(float x0, float y0, float x1, float y1) {
    float dx = x1 - x0, dy = y1 - y0;
    float d = fsq(dx * dx + dy * dy);
    int n = (int)(d / 4) + 1;
    int gx = (int)(x1 / TS), gy = (int)(y1 / TS);
    for (int i = 0; i <= n; i++) {
        float t = (float)i / (float)n;
        int tx = (int)((x0 + dx * t) / TS), ty = (int)((y0 + dy * t) / TS);
        if (tx == gx && ty == gy) return 1;
        if (!twalk(tx, ty)) return 0;
    }
    return 1;
}

/* BFS pathfinding on the tile grid */
static i16 bprev[MW * MH];
static i16 bq[MW * MH];
#define MAXPATH 400
static int find_path(int sx, int sy, int gx, int gy, i16 *out) {
    if (!twalk(sx, sy) || !twalk(gx, gy)) return 0;
    for (int i = 0; i < MW * MH; i++) bprev[i] = -1;
    int s = sy * MW + sx, g = gy * MW + gx, head = 0, tail = 0;
    bq[tail++] = (i16)s; bprev[s] = (i16)s;
    static const int ddx[4] = {1, -1, 0, 0}, ddy[4] = {0, 0, 1, -1};
    while (head < tail) {
        int c = bq[head++];
        if (c == g) break;
        int cx = c % MW, cy = c / MW;
        for (int d = 0; d < 4; d++) {
            int nx = cx + ddx[d], ny = cy + ddy[d];
            if (!twalk(nx, ny)) continue;
            int n = ny * MW + nx;
            if (bprev[n] >= 0) continue;
            bprev[n] = (i16)c; bq[tail++] = (i16)n;
        }
    }
    if (bprev[g] < 0) return 0;
    int len = 0;
    for (int c = g; c != s; c = bprev[c]) len++;
    if (len > MAXPATH) return 0;
    int idx = len - 1;
    for (int c = g; c != s; c = bprev[c]) out[idx--] = (i16)c;
    return len;
}

/* ---------------------------------------------------------------- players */
#define NP 8
/* ME = "the player whose input is being processed". It is the local viewer while rendering/UI and is set to each
   human in turn (and to 0 otherwise) while the simulation runs, so every machine computes the same thing. */
static int me_cur = 0;
#define ME me_cur
static int LOC = 0;          /* the slot this screen plays */
static int human[NP];        /* 1 = a person controls this slot, 0 = bot */
static int keys_p[NP];       /* held movement keys per slot */
#define NTASK 5
static const u32 COL[NP] = {RGB(197, 17, 17), RGB(30, 60, 220), RGB(17, 127, 45), RGB(237, 84, 186),
                            RGB(239, 125, 13), RGB(245, 245, 87), RGB(63, 71, 78), RGB(214, 224, 240)};
static const char *CNAME[NP] = {"RED", "BLUE", "GREEN", "PINK", "ORANGE", "YELLOW", "BLACK", "WHITE"};

enum { BS_IDLE, BS_GOTASK, BS_DOTASK, BS_HUNT, BS_FAKE, BS_FAKEDO, BS_FIX, BS_WANDER };

typedef struct {
    float x, y; int alive, imp, flip, moving; float anim;
    i16 path[MAXPATH]; int plen, pidx; float fx, fy;
    int bs; float wait; int target; float repath, huntT;
    int tasks[NTASK], tdone[NTASK], cur;
    float killcd, ventcd;
    float sus[NP], lastSeen[NP], lsx[NP], lsy[NP];
    int vote; float voteAt; int emerg, accused;
} Player;
static Player pl[NP];

typedef struct { float x, y, t; int victim, active; } Body;
static Body bodies[NP];

enum { ST_TITLE, ST_REVEAL, ST_PLAY, ST_SPLASH, ST_KILLED, ST_MEETING, ST_EJECT, ST_OVER };
static int state;
static float stT, gtime;
static int numImp = 2;
static int tasksDone, tasksTotal;
static int killCount;
static int lights, fixer; static float sabcd, fixDelay;
static int showMap;
static int splashKind, reporter, reportBody, killerOfMe, ejected, winner;
static int keys, mx, my, mdown, mclick, mrel;
static int mg_on, mg_type, mg_slot;
static int showMap;
static float killT; static int killShow;   /* local "you were killed" splash */
static int tpend[NTASK];                      /* tasks I finished locally, waiting for the sim to confirm */
static int kq[16], nkq;
static float camx, camy;

/* stars */
static float sx_[140], sy_[140], ss_[140];

static float vision_of(int i) { if (pl[i].imp) return 190; return lights ? 60 : 150; }
static float d2(float ax, float ay, float bx, float by) { return (ax - bx) * (ax - bx) + (ay - by) * (ay - by); }
static int sees(int a, float x, float y) {
    float r = vision_of(a);
    if (d2(pl[a].x, pl[a].y, x, y) > r * r) return 0;
    return los(pl[a].x, pl[a].y - 8, x, y - 6);
}
static int alive_imps(void) { int n = 0; for (int i = 0; i < NP; i++) if (pl[i].alive && pl[i].imp) n++; return n; }
static int alive_crew(void) { int n = 0; for (int i = 0; i < NP; i++) if (pl[i].alive && !pl[i].imp) n++; return n; }

/* ----------------------------------------------------------- crew sprite */
/* parts: 0 none, 1 body, 2 body shade, 3 visor, 4 visor highlight, 5 bone, 6 visor shade */
static int crew_part(int lx, int ly, int leg, int dead) {
    int p = 0;
    /* backpack */
    if (ly >= -16 && ly <= -8 && lx >= -9 && lx <= -7) {
        if (!((lx == -9) && (ly == -16 || ly == -8))) p = 2;
    }
    /* legs, with a walk cycle swing */
    if (ly >= -6 && ly <= 0 && lx >= -6 && lx <= 6) {
        int lb = -1 - (leg == 1), rb = 0 - (leg == 2);
        if (lx >= -5 && lx <= -1 && ly <= lb) p = 2;
        if (lx >= 1 && lx <= 5 && ly <= rb) p = 1;
    }
    /* rounded torso */
    if (ly >= -20 && ly <= -6 && lx >= -6 && lx <= 6) {
        int ok = 1;
        if (ly < -17) { int dy = ly + 17; ok = lx * lx * 36 + dy * dy * 144 <= 1296; }
        if (ok) p = (lx <= -4 || ly >= -8) ? 2 : 1;
    }
    /* glass visor */
    { int dx = lx - 1, dy = ly + 14;
      if (dx * dx * 36 + dy * dy * 100 <= 900) {
          p = dy >= 1 ? 6 : 3;
          if (dy <= -1 && dx <= 0) p = 4;
      } }
    return p;
}
/* body of a dead crewmate, lying on its side (skeleton optional) */
static int dead_part(int lx, int ly) {
    int p = 0;
    { int dx = lx, dy = ly + 7;
      if (dx * dx * 25 + dy * dy * 81 <= 2025) p = (dy >= 2) ? 2 : 1; }
    { int vx = lx + 6, vy = ly + 6;
      if (vx * vx * 36 + vy * vy * 144 <= 900) p = vy >= 1 ? 6 : 3; }
    if (lx >= 2 && lx <= 3 && ly >= -16 && ly <= -10) p = 5;
    if (ly == -16 && ((lx >= 0 && lx <= 1) || (lx >= 4 && lx <= 5))) p = 5;
    if (ly == -17 && (lx == 0 || lx == 5)) p = 5;
    return p;
}
static void draw_crew(int sx, int sy, int c, int flip, int leg, int mode, int s) {
    /* mode 0 alive, 1 dead body, 2 ghost */
    u32 body = COL[c], dark = shade(COL[c], 145), outl = RGB(0, 0, 0);
    u32 visor = RGB(160, 208, 224), vhl = RGB(240, 252, 255), vsh = RGB(74, 116, 148), bone = RGB(242, 242, 232);
    if (c == 6) outl = RGB(120, 130, 142);
    int y0 = mode == 1 ? -20 : -23, y1 = mode == 1 ? 4 : 2;
    for (int py = y0 * s; py <= y1 * s; py++)
        for (int px = -13 * s; px <= 13 * s; px++) {
            int lx = fdiv(px, s), ly = fdiv(py, s);
            if (flip) lx = -lx;
            int p = mode == 1 ? dead_part(lx, ly) : crew_part(lx, ly, leg, 0);
            if (mode == 2 && ly > -8) p = 0;
            u32 col;
            if (!p) {
                int n = mode == 1
                    ? (dead_part(lx + 1, ly) || dead_part(lx - 1, ly) || dead_part(lx, ly + 1) || dead_part(lx, ly - 1))
                    : (crew_part(lx + 1, ly, leg, 0) || crew_part(lx - 1, ly, leg, 0) ||
                       crew_part(lx, ly + 1, leg, 0) || crew_part(lx, ly - 1, leg, 0));
                if (mode == 2) n = n && ly <= -8;
                if (!n) continue;
                col = outl;
            } else col = p == 1 ? body : p == 2 ? dark : p == 3 ? visor : p == 4 ? vhl : p == 5 ? bone : vsh;
            if (mode == 2) pblend(sx + px, sy + py, col, 120); else pset(sx + px, sy + py, col);
        }
}

static void shadow(int cx, int cy, int rx, int ry, int a) {
    for (int j = -ry; j <= ry; j++)
        for (int i = -rx; i <= rx; i++)
            if (i * i * ry * ry + j * j * rx * rx <= rx * rx * ry * ry) {
                int x = cx + i, y = cy + j;
                if ((unsigned)x < W && (unsigned)y < H) fb[y * W + x] = mix(fb[y * W + x], RGB(0, 0, 0), a);
            }
}

/* ------------------------------------------------------------- game setup */
static void reset_bot_state(int i) { pl[i].bs = BS_IDLE; pl[i].plen = 0; pl[i].pidx = 0; pl[i].wait = rndf() * 1.5f; }

static void place_round(void) {
    for (int i = 0; i < NP; i++) {
        float a = (float)i / NP * 6.2831853f;
        pl[i].x = BTN_X + fsin(a + 1.5707963f) * 72;
        pl[i].y = BTN_Y + fsin(a) * 52 + 12;
        pl[i].flip = pl[i].x > BTN_X;
        reset_bot_state(i);
        pl[i].vote = -2;
        if (pl[i].imp) pl[i].killcd = 12 + rndf() * 3;
        for (int j = 0; j < NP; j++) { pl[i].sus[j] *= 0.5f; pl[i].lastSeen[j] = -100; }
    }
    for (int i = 0; i < NP; i++) bodies[i].active = 0;
    lights = 0; sabcd = 12; showMap = 0;
}

static void new_game(void) {
    memset(pl, 0, sizeof(pl));
    for (int i = 0; i < NTASK; i++) tpend[i] = 0;
    killShow = 0; killT = 0; killCount = 0; mg_on = 0; showMap = 0;
    int perm[NP];
    for (int i = 0; i < NP; i++) perm[i] = i;
    for (int i = NP - 1; i > 0; i--) { int j = rndi(i + 1); int t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    for (int i = 0; i < numImp; i++) pl[perm[i]].imp = 1;
    tasksTotal = 0; tasksDone = 0;
    for (int i = 0; i < NP; i++) {
        pl[i].alive = 1;
        int sp[NST];
        for (int k = 0; k < NST; k++) sp[k] = k;
        for (int k = NST - 1; k > 0; k--) { int j = rndi(k + 1); int t = sp[k]; sp[k] = sp[j]; sp[j] = t; }
        for (int k = 0; k < NTASK; k++) { pl[i].tasks[k] = sp[k]; pl[i].tdone[k] = 0; }
        if (!pl[i].imp) tasksTotal += NTASK;
    }
    place_round();
    state = ST_REVEAL; stT = 0;
}

/* -------------------------------------------------------------- minigames */
#define PX 170
#define PY 40
#define PW 300
#define PH 280
static int w_l[4], w_r[4], w_conn[4], w_sel;
static int sq_num[10], sq_next; static float sq_err;
static float hold_p;
static float card_x, card_t, card_off; static int card_drag;
static char mg_msg[40]; static float mg_msgT, mg_doneT;
static const u32 WIRECOL[4] = {RGB(230, 40, 40), RGB(40, 90, 240), RGB(250, 220, 40), RGB(230, 60, 230)};

/* events produced by this screen, collected by the page and fed back into the sim at the right tick */
#define EV_KEY 1
#define EV_VOTE 2
#define EV_CHAT 3
#define EV_TASK 4
#define EV_DROP 5
typedef struct { int type, arg; char txt[44]; } OutEv;
static OutEv outq[32]; static int nout;
static void emit(int type, int arg, const char *txt) {
    if (nout >= 32) return;
    outq[nout].type = type; outq[nout].arg = arg; outq[nout].txt[0] = 0;
    if (txt) scpy(outq[nout].txt, txt, 44);
    nout++;
}
static int mg_sent;
static void open_mg(int slot) {
    mg_sent = 0;
    mg_on = 1; mg_slot = slot; mg_type = st[pl[ME].tasks[slot]].type;
    mg_msg[0] = 0; mg_msgT = 0; mg_doneT = 0;
    for (int i = 0; i < 4; i++) { w_l[i] = i; w_r[i] = i; w_conn[i] = -1; }
    for (int i = 3; i > 0; i--) { int j = lrndi(i + 1), t = w_l[i]; w_l[i] = w_l[j]; w_l[j] = t; }
    for (int i = 3; i > 0; i--) { int j = lrndi(i + 1), t = w_r[i]; w_r[i] = w_r[j]; w_r[j] = t; }
    w_sel = -1;
    for (int i = 0; i < 10; i++) sq_num[i] = i + 1;
    for (int i = 9; i > 0; i--) { int j = lrndi(i + 1), t = sq_num[i]; sq_num[i] = sq_num[j]; sq_num[j] = t; }
    sq_next = 1; sq_err = 0; hold_p = 0; card_x = 0; card_drag = 0;
}
static void mg_complete(void) {
    if (!mg_sent) { mg_sent = 1; tpend[mg_slot] = 1; emit(EV_TASK, mg_slot, 0); }
    scpy(mg_msg, "TASK COMPLETE!", 40); mg_msgT = 1; mg_doneT = 0.8f;
}
static int in_rect(int x, int y, int w, int h) { return mx >= x && my >= y && mx < x + w && my < y + h; }

static void mg_update(float dt) {
    if (mg_msgT > 0) mg_msgT -= dt;
    if (mg_doneT > 0) { mg_doneT -= dt; if (mg_doneT <= 0) mg_on = 0; return; }
    if (mg_type == MG_WIRES) {
        if (mclick) {
            for (int i = 0; i < 4; i++) {
                int lx = PX + 34, ly = PY + 70 + i * 50, rx = PX + PW - 34;
                if (d2((float)mx, (float)my, (float)lx, (float)ly) < 18 * 18 && w_conn[i] < 0) w_sel = i;
                if (d2((float)mx, (float)my, (float)rx, (float)ly) < 18 * 18 && w_sel >= 0) {
                    int used = 0;
                    for (int k = 0; k < 4; k++) if (w_conn[k] == i) used = 1;
                    if (!used && w_r[i] == w_l[w_sel]) { w_conn[w_sel] = i; w_sel = -1; }
                    else { w_sel = -1; scpy(mg_msg, "WRONG WIRE", 40); mg_msgT = 0.8f; }
                }
            }
            int all = 1; for (int i = 0; i < 4; i++) if (w_conn[i] < 0) all = 0;
            if (all) mg_complete();
        }
    } else if (mg_type == MG_SEQ) {
        if (sq_err > 0) sq_err -= dt;
        if (mclick) for (int i = 0; i < 10; i++) {
            int bx = PX + 20 + (i % 5) * 54, by = PY + 100 + (i / 5) * 60;
            if (in_rect(bx, by, 48, 48)) {
                if (sq_num[i] == sq_next) { sq_next++; if (sq_next > 10) mg_complete(); }
                else if (sq_num[i] >= sq_next) { sq_next = 1; sq_err = 0.5f; }
            }
        }
    } else if (mg_type == MG_HOLD) {
        float rate = st[pl[ME].tasks[mg_slot]].room == 13 ? 0.2f : 0.34f;
        if ((mdown && in_rect(PX + 90, PY + 180, 120, 40)) || (keys & 16)) {
            hold_p += dt * rate; if (hold_p >= 1) { hold_p = 1; mg_complete(); }
        }
    } else if (mg_type == MG_CARD) {
        int slotx = PX + 20, cardw = 70, maxx = PW - 40 - cardw;
        if (mclick && in_rect(slotx + (int)card_x, PY + 120, cardw, 46)) { card_drag = 1; card_t = 0; card_off = (float)mx - card_x; }
        if (card_drag) {
            card_t += dt;
            card_x = (float)mx - card_off; if (card_x < 0) card_x = 0; if (card_x > maxx) card_x = (float)maxx;
            if (mrel || !mdown) {
                card_drag = 0;
                if (card_x >= maxx - 4) {
                    if (card_t < 0.45f) scpy(mg_msg, "TOO FAST. TRY AGAIN.", 40);
                    else if (card_t > 1.6f) scpy(mg_msg, "TOO SLOW. TRY AGAIN.", 40);
                    else { mg_complete(); return; }
                } else scpy(mg_msg, "BAD READ. TRY AGAIN.", 40);
                mg_msgT = 1.2f; card_x = 0;
            }
        }
    }
}

static void mg_draw(void) {
    brect(0, 0, W, H, RGB(0, 0, 0), 140);
    frect(PX - 4, PY - 4, PW + 8, PH + 8, RGB(20, 20, 24));
    frect(PX, PY, PW, PH, RGB(70, 76, 88));
    orect(PX, PY, PW, PH, RGB(150, 160, 175));
    const Station *s = &st[pl[ME].tasks[mg_slot]];
    textc(PX + PW / 2, PY + 10, s->name, 2, RGB(255, 255, 255));
    if (mg_type == MG_WIRES) {
        for (int i = 0; i < 4; i++) {
            int ly = PY + 70 + i * 50;
            frect(PX + 10, ly - 6, 24, 12, WIRECOL[w_l[i]]);
            frect(PX + PW - 34, ly - 6, 24, 12, WIRECOL[w_r[i]]);
            fcircle(PX + 34, ly, 6, RGB(200, 160, 60)); fcircle(PX + PW - 34, ly, 6, RGB(200, 160, 60));
            if (w_conn[i] >= 0) dline(PX + 34, ly, PX + PW - 34, PY + 70 + w_conn[i] * 50, WIRECOL[w_l[i]], 6);
        }
        if (w_sel >= 0) dline(PX + 34, PY + 70 + w_sel * 50, mx, my, WIRECOL[w_l[w_sel]], 6);
        textc(PX + PW / 2, PY + PH - 20, "CONNECT MATCHING COLORS", 1, RGB(220, 220, 220));
    } else if (mg_type == MG_SEQ) {
        text(PX + 20, PY + 50, "PRESS 1 TO 10 IN ORDER", 1, RGB(230, 230, 230));
        for (int i = 0; i < 10; i++) {
            int bx = PX + 20 + (i % 5) * 54, by = PY + 100 + (i / 5) * 60;
            int lit = sq_num[i] < sq_next;
            u32 c = sq_err > 0 ? RGB(170, 40, 40) : lit ? RGB(60, 190, 90) : RGB(40, 60, 120);
            frect(bx, by, 48, 48, c); orect(bx, by, 48, 48, RGB(200, 210, 230));
            sclr(); saddi(sq_num[i]);
            textc(bx + 24, by + 17, sb, 2, RGB(255, 255, 255));
        }
    } else if (mg_type == MG_HOLD) {
        frect(PX + 30, PY + 110, 240, 22, RGB(30, 30, 30));
        frect(PX + 32, PY + 112, (int)(236 * hold_p), 18, RGB(70, 210, 90));
        sclr(); saddi((int)(hold_p * 100)); sadd("%");
        textc(PX + PW / 2, PY + 80, sb, 2, RGB(255, 255, 255));
        int on = mdown && in_rect(PX + 90, PY + 180, 120, 40);
        frect(PX + 90, PY + 180, 120, 40, on ? RGB(200, 60, 60) : RGB(160, 40, 40));
        orect(PX + 90, PY + 180, 120, 40, RGB(255, 200, 200));
        textc(PX + PW / 2, PY + 194, "HOLD", 2, RGB(255, 255, 255));
        textc(PX + PW / 2, PY + PH - 20, "HOLD BUTTON (OR E) UNTIL DONE", 1, RGB(220, 220, 220));
    } else if (mg_type == MG_CARD) {
        frect(PX + 16, PY + 116, PW - 32, 54, RGB(30, 30, 34));
        frect(PX + 16, PY + 140, PW - 32, 6, RGB(10, 10, 10));
        int cx = PX + 20 + (int)card_x;
        frect(cx, PY + 120, 70, 46, RGB(230, 230, 210)); orect(cx, PY + 120, 70, 46, RGB(90, 90, 80));
        frect(cx + 6, PY + 128, 22, 26, RGB(100, 160, 230)); frect(cx + 34, PY + 132, 30, 3, RGB(90, 90, 90));
        frect(cx + 34, PY + 140, 26, 3, RGB(90, 90, 90));
        textc(PX + PW / 2, PY + 70, "DRAG CARD ACROSS SLOT", 1, RGB(230, 230, 230));
        textc(PX + PW / 2, PY + 84, "NOT TOO FAST, NOT TOO SLOW", 1, RGB(180, 180, 180));
    }
    if (mg_msgT > 0) textc(PX + PW / 2, PY + PH - 44, mg_msg, 2, mg_doneT > 0 ? RGB(90, 255, 120) : RGB(255, 210, 80));
    text(PX + PW - 58, PY + PH + 8, "ESC CLOSE", 1, RGB(200, 200, 200));
}

/* ------------------------------------------------------------ bots / AI */
static void bot_goto(int i, float x, float y) {
    Player *p = &pl[i];
    p->plen = find_path((int)(p->x / TS), (int)(p->y / TS), (int)(x / TS), (int)(y / TS), p->path);
    p->pidx = 0; p->fx = x; p->fy = y;
}
static int bot_move(int i, float dt, float speed) {
    Player *p = &pl[i];
    float tx, ty;
    if (p->pidx < p->plen) { int c = p->path[p->pidx]; tx = (float)((c % MW) * TS + 8); ty = (float)((c / MW) * TS + 10); }
    else { tx = p->fx; ty = p->fy; }
    float dx = tx - p->x, dy = ty - p->y, d = fsq(dx * dx + dy * dy);
    float step = speed * dt;
    p->moving = 1;
    if (d <= step + 0.01f) {
        p->x = tx; p->y = ty;
        if (p->pidx < p->plen) {
            p->pidx++;
            int look = 0;
            while (p->pidx + 1 < p->plen && look < 6) {
                int c = p->path[p->pidx + 1];
                float nx = (float)((c % MW) * TS + 8), ny = (float)((c / MW) * TS + 10);
                if (!los(p->x, p->y, nx, ny) || !los(p->x + 5, p->y, nx + 5, ny) || !los(p->x - 5, p->y, nx - 5, ny)) break;
                p->pidx++; look++;
            }
            return 0;
        }
        p->moving = 0;
        return 1;
    }
    p->x += dx / d * step; p->y += dy / d * step;
    if (fab(dx) > 0.5f) p->flip = dx < 0;
    p->anim += dt;
    return 0;
}
static int st_x(int s) { return st[s].tx * TS + 8; }
static int st_y(int s) { return st[s].ty * TS + 12; }

static void start_report(int who, int body);
static void check_win(void);

static void do_kill(int k, int v) {
    Player *K = &pl[k], *V = &pl[v];
    killCount++;
    V->alive = 0;
    bodies[v].active = 1; bodies[v].x = V->x; bodies[v].y = V->y; bodies[v].t = gtime; bodies[v].victim = v;
    K->x = V->x; K->y = V->y; K->killcd = 25;
    for (int b = 0; b < NP; b++) {
        if (human[b] || !pl[b].alive || pl[b].imp || b == k) continue;
        if (sees(b, K->x, K->y)) pl[b].sus[k] += 100;
    }
    reset_bot_state(v);
    if (v == LOC) { killerOfMe = k; killShow = 1; killT = 0; mg_on = 0; showMap = 0; }
    check_win();
}
static int no_witness(int k, int t) {
    float r = lights ? 70 : 128;
    for (int j = 0; j < NP; j++) {
        if (j == t || j == k || !pl[j].alive || pl[j].imp) continue;
        if (d2(pl[j].x, pl[j].y, pl[k].x, pl[k].y) < r * r && los(pl[j].x, pl[j].y - 8, pl[k].x, pl[k].y - 8)) return 0;
    }
    return 1;
}
static int near_vent(float x, float y, float r) {
    for (int v = 0; v < NVENT; v++) if (d2(x, y, (float)(vents[v][0] * TS + 8), (float)(vents[v][1] * TS + 10)) < r * r) return v;
    return -1;
}
static int next_vent(int v) {
    int g = vents[v][2];
    for (int k = 1; k <= NVENT; k++) { int n = (v + k) % NVENT; if (vents[n][2] == g) return n; }
    return v;
}

static void crew_pick_task(int i) {
    Player *p = &pl[i];
    int opts[NTASK], n = 0;
    for (int k = 0; k < NTASK; k++) if (!p->tdone[k]) opts[n++] = k;
    if (n == 0) { p->bs = BS_WANDER; int s = rndi(NST); bot_goto(i, (float)st_x(s), (float)st_y(s) + 10); return; }
    /* run away from the most suspicious player */
    int suspect = -1; float bv = 0;
    for (int j = 0; j < NP; j++) if (j != i && pl[j].alive && p->sus[j] > bv) { bv = p->sus[j]; suspect = j; }
    int cur;
    if (suspect >= 0 && bv >= 35 && rndf() < 0.75f) {
        float best = -1; cur = opts[0];
        for (int q = 0; q < n; q++) {
            int st = p->tasks[opts[q]];
            float d = d2((float)st_x(st), (float)st_y(st), pl[suspect].x, pl[suspect].y);
            if (d > best) { best = d; cur = opts[q]; }
        }
    } else {
        cur = opts[rndi(n)];
    }
    p->cur = cur;
    p->bs = BS_GOTASK;
    bot_goto(i, (float)st_x(p->tasks[p->cur]), (float)st_y(p->tasks[p->cur]));
}

static void crew_ai(int i, float dt) {
    Player *p = &pl[i];
    float speed = p->alive ? 62 : 58;
    if (p->alive) {
        for (int b = 0; b < NP; b++) if (bodies[b].active && sees(i, bodies[b].x, bodies[b].y)) { start_report(i, b); return; }
        if (lights && i == fixer && fixDelay <= 0 && p->bs != BS_FIX) { p->bs = BS_FIX; bot_goto(i, LIGHT_X, LIGHT_Y + 12); }
    }
    switch (p->bs) {
    case BS_IDLE:
        p->moving = 0; p->wait -= dt;
        if (p->wait <= 0) crew_pick_task(i);
        break;
    case BS_GOTASK:
        if (bot_move(i, dt, speed)) { p->bs = BS_DOTASK; p->wait = 2.5f + rndf() * 3.5f; }
        break;
    case BS_DOTASK: {
        /* leave early if an impostor is watching us */
        for (int j = 0; j < NP; j++) if (!human[j] && pl[j].alive && pl[j].imp && sees(j, p->x, p->y) && p->wait > 0.2f) p->wait = 0.2f;
        p->moving = 0; p->wait -= dt;
        if (p->wait <= 0) {
            if (!p->tdone[p->cur]) { p->tdone[p->cur] = 1; tasksDone++; check_win(); }
            p->bs = BS_IDLE; p->wait = 0.3f + rndf();
        }
        break; }
    case BS_WANDER:
        if (bot_move(i, dt, speed)) { p->bs = BS_IDLE; p->wait = 2 + rndf() * 4; }
        break;
    case BS_FIX:
        if (!lights) { p->bs = BS_IDLE; break; }
        if (bot_move(i, dt, speed * 1.15f)) { lights = 0; p->bs = BS_IDLE; p->wait = 1; }
        break;
    default: p->bs = BS_IDLE;
    }
}

static void imp_ai(int i, float dt) {
    Player *p = &pl[i];
    p->ventcd -= dt;
    switch (p->bs) {
    case BS_IDLE:
    case BS_FAKEDO:
        p->moving = 0; p->wait -= dt;
        if (p->wait <= 0) {
            if (p->killcd < 6 && rndf() < 0.9f) {
                int opts[NP], n = 0;
                for (int j = 0; j < NP; j++) if (pl[j].alive && !pl[j].imp) opts[n++] = j;
                if (n) {
                    /* pick the crewmate we can catch: nearest one */
                    float bd = 1e9f; p->target = opts[0];
                    for (int q = 0; q < n; q++) {
                        float dd = d2(p->x, p->y, pl[opts[q]].x, pl[opts[q]].y);
                        if (dd < bd) { bd = dd; p->target = opts[q]; }
                    }
                    p->bs = BS_HUNT; p->huntT = 0; p->repath = 0; break;
                }
            }
            int s = rndi(NST); p->bs = BS_FAKE; bot_goto(i, (float)st_x(s), (float)st_y(s));
        }
        break;
    case BS_FAKE:
        if (bot_move(i, dt, 68)) { p->bs = BS_FAKEDO; p->wait = 2 + rndf() * 3; }
        break;
    case BS_HUNT: {
        Player *t = &pl[p->target];
        p->huntT += dt;
        if (!t->alive || p->huntT > 18) { p->bs = BS_IDLE; p->wait = 0.5f; break; }
        /* try the kill first: we're close to the victim */
        if (p->killcd <= 0 && d2(p->x, p->y, t->x, t->y) < 26 * 26 && no_witness(i, p->target)) {
            do_kill(i, p->target);
            if (state != ST_PLAY) return;
            int v = near_vent(p->x, p->y, 110);
            if (v >= 0) { int n = next_vent(v); p->x = (float)(vents[n][0] * TS + 8); p->y = (float)(vents[n][1] * TS + 10); }
            else { int s2 = rndi(NST); p->x = (float)st_x(s2); p->y = (float)st_y(s2); }
            int s = rndi(NST); p->bs = BS_FAKE; p->wait = 0.8f + rndf() * 0.8f; bot_goto(i, (float)st_x(s), (float)st_y(s));
            break;
        }
        /* flee only when we would be seen by too many eyes */
        int watched = 0; int close = 0;
        for (int j = 0; j < NP; j++) {
            if (human[j] || !pl[j].alive || pl[j].imp) continue;
            float dd = d2(p->x, p->y, pl[j].x, pl[j].y);
            if (dd < 110 * 110 && sees(j, p->x, p->y)) watched++;
            if (dd < 40 * 40 && sees(j, p->x, p->y)) close++;
        }
        if (watched >= 2 || close >= 1) {
            int v = near_vent(p->x, p->y, 130);
            if (v >= 0) { int nv = next_vent(v); bot_goto(i, (float)(vents[nv][0] * TS + 8), (float)(vents[nv][1] * TS + 10)); }
            else { int s2 = rndi(NST); bot_goto(i, (float)st_x(s2), (float)st_y(s2)); }
            p->bs = BS_FAKE; p->wait = 1.2f + rndf() * 1.5f; p->moving = 1;
            break;
        }
        /* walk toward the victim: live position if visible, otherwise the last known position */
        int seen = sees(i, t->x, t->y);
        float vx = t->x, vy = t->y;
        if (!seen && p->lastSeen[p->target] > 0 && gtime - p->lastSeen[p->target] < 12) {
            vx = p->lsx[p->target]; vy = p->lsy[p->target];
        }
        p->repath -= dt;
        if (p->repath <= 0) { p->repath = 0.45f; bot_goto(i, vx, vy); }
        bot_move(i, dt, 92);
        break;
    }
    default: p->bs = BS_IDLE;
    }
}

static float seenAcc;
static void update_memory(float dt) {
    seenAcc += dt;
    if (seenAcc < 0.25f) return;
    seenAcc = 0;
    for (int b = 0; b < NP; b++) {
        if (human[b] || !pl[b].alive) continue;
        for (int j = 0; j < NP; j++) {
            if (j == b || !pl[j].alive) continue;
            if (sees(b, pl[j].x, pl[j].y)) { pl[b].lastSeen[j] = gtime; pl[b].lsx[j] = pl[j].x; pl[b].lsy[j] = pl[j].y; }
        }
    }
}

/* -------------------------------------------------------------- meetings */
typedef struct { int who; char txt[56]; float t; } Msg;
#define MAXMSG 80
static Msg msgs[MAXMSG]; static int nmsg;
static float meetDur = 36;
static int meetResults; /* 0 voting, 1 showing results */
static float resT;
static int tally[NP + 1];
static char chatbuf[48]; static int chatlen, chatfocus;

/* Keep messages ordered by their display time so scheduled bot replies
   interleave correctly with what the player types. */
static void ins_msg(int who, const char *t, float tm) {
    if (nmsg >= MAXMSG) {
        for (int i = 1; i < MAXMSG; i++) msgs[i - 1] = msgs[i];
        nmsg = MAXMSG - 1;
    }
    int pos = nmsg;
    while (pos > 0 && msgs[pos - 1].t > tm) { msgs[pos] = msgs[pos - 1]; pos--; }
    msgs[pos].who = who; scpy(msgs[pos].txt, t, 56); msgs[pos].t = tm; nmsg++;
}
static void add_msg(int who, const char *t, float *tm) {
    ins_msg(who, t, *tm);
    *tm += 1.1f + rndf() * 1.1f;
}
static int rand_alive_except(int a, int b, int crewOnly) {
    int o[NP], n = 0;
    for (int j = 0; j < NP; j++) if (pl[j].alive && j != a && j != b && (!crewOnly || !pl[j].imp)) o[n++] = j;
    return n ? o[rndi(n)] : -1;
}
static void filler(int i, float *tm) {
    int r = rndi(7), o;
    sclr();
    switch (r) {
    case 0: sadd("WHERE?"); break;
    case 1: sadd("I WAS IN "); sadd(room_name(pl[i].x, pl[i].y)); break;
    case 2: sadd("NO INFO. SKIP?"); break;
    case 3: sadd("I WAS DOING TASKS"); break;
    case 4: o = rand_alive_except(i, -1, 0); if (o < 0) { sadd("HMM..."); break; } sadd("I WAS WITH "); sadd(CNAME[o]); break;
    case 5: sadd("WHO?"); break;
    default: sadd("HMM... DONT SKIP"); break;
    }
    add_msg(i, sb, tm);
}
static void accuse_all(int target, float amount, int except) {
    for (int b = 0; b < NP; b++) if (!human[b] && b != except && pl[b].alive && !pl[b].imp && b != target) pl[b].sus[target] += amount;
    pl[target].accused++;
}

/* ------------------------------------------------------------- player chat */
static int has(const char *h, const char *n) {
    int hn = slen(h), nn = slen(n);
    if (nn == 0) return 0;
    for (int i = 0; i + nn <= hn; i++) {
        int ok = 1;
        for (int j = 0; j < nn; j++) if (h[i + j] != n[j]) { ok = 0; break; }
        if (ok) return 1;
    }
    return 0;
}
static int find_named(const char *h) {
    for (int i = 0; i < NP; i++) if (has(h, CNAME[i])) return i;
    return -1;
}
static void chat_addch(int c) {
    chatfocus = 1;
    if (chatlen < 40 && c >= 32 && c <= 95) { chatbuf[chatlen++] = (char)c; chatbuf[chatlen] = 0; }
}
static void bot_reply(int i, const char *t, float *tm) {
    if (i < 0 || human[i]) return;
    ins_msg(i, t, *tm);
    *tm += 1.0f + rndf() * 1.1f;
}
/* SIM: player ME said `cb` in the meeting; bots may answer. Runs identically on every machine. */
static void sim_chat(const char *cb) {
    if (slen(cb) <= 0) return;
    int named = find_named(cb);
    int hot = has(cb, "SUS") || has(cb, "VENT") || has(cb, "SAW") || has(cb, "KILL") ||
              has(cb, "IMPOSTOR") || has(cb, "FAKE") || has(cb, "LIE");
    ins_msg(ME, cb, stT);
    float tm = stT + 0.8f + rndf() * 0.7f;
    if (named >= 0 && named != ME && hot) {
        /* your accusation genuinely shifts bot opinions and their votes */
        for (int b = 0; b < NP; b++) {
            if (human[b] || !pl[b].alive || pl[b].imp || b == named) continue;
            pl[b].sus[named] += 30 + rndi(30);
            if (pl[b].vote == -2 && pl[b].voteAt < stT + 2.5f) pl[b].voteAt = stT + 2.5f + rndf() * 3;
        }
        if (pl[named].alive) {
            sclr(); sadd("WHY ME? I WAS IN "); sadd(room_name(pl[named].x, pl[named].y)); bot_reply(named, sb, &tm);
            if (pl[named].imp) bot_reply(named, "THAT IS A LIE. TRUST ME.", &tm);
        }
        int o = rand_alive_except(ME, named, 1);
        if (o >= 0) {
            if (rndf() < 0.55f) { sclr(); sadd("OK "); sadd(CNAME[named]); sadd(" IS SUS"); }
            else { sclr(); sadd("GOOD CALL, "); sadd(CNAME[ME]); }
            bot_reply(o, sb, &tm);
        }
        if (rndf() < 0.55f) {
            int o2 = rand_alive_except(ME, named, 1);
            if (o2 >= 0) { sclr(); sadd("REALLY? "); sadd(CNAME[named]); sadd(" WAS WITH ME"); bot_reply(o2, sb, &tm); }
        }
    } else if (has(cb, "SKIP")) {
        for (int b = 0; b < NP; b++) if (!human[b] && pl[b].alive && !pl[b].imp && pl[b].vote == -2 && rndf() < 0.6f) pl[b].vote = -1;
        int o = rand_alive_except(ME, -1, 1);
        bot_reply(o, rndf() < 0.5f ? "FINE. SKIP." : "OK, NO INFO. SKIP", &tm);
    } else if (has(cb, "WHERE") || has(cb, "WHO")) {
        for (int n = 0; n < 2; n++) {
            int o = rand_alive_except(ME, -1, 0);
            if (o < 0) break;
            if (pl[o].imp) bot_reply(o, "I WAS DOING TASKS IN ADMIN", &tm);
            else { sclr(); sadd("I WAS IN "); sadd(room_name(pl[o].x, pl[o].y)); bot_reply(o, sb, &tm); }
        }
    } else {
        static const char *gen[6] = {"OK", "ANYONE SEE A BODY?", "WHO IS SUS?", "I AM DOING TASKS", "WE NEED A VOTE", "HMM..."};
        int o = rand_alive_except(ME, -1, 0);
        bot_reply(o, gen[rndi(6)], &tm);
    }
}
/* UI: send what I typed (the sim inserts it, so everyone sees it) */
static void chat_send(void) {
    if (chatlen <= 0) { chatfocus = 0; return; }
    emit(EV_CHAT, 0, chatbuf);
    chatlen = 0; chatbuf[0] = 0; chatfocus = 0;
}
static const char *QUICK[4] = {"SUS", "WHERE?", "SKIP", "DOING TASKS"};
static void chat_quick(int q) {
    if (q < 0 || q > 3 || meetResults) return;
    emit(EV_CHAT, 0, QUICK[q]);
}

static void start_meeting(void) {
    state = ST_MEETING; stT = 0; nmsg = 0; meetResults = 0; resT = 0; mg_on = 0; showMap = 0;
    chatlen = 0; chatbuf[0] = 0; chatfocus = 0;
    for (int i = 0; i < NP; i++) { pl[i].vote = -2; pl[i].accused = 0; pl[i].voteAt = 7 + rndf() * 10; }
    /* crew bots recall who was seen near each body around time of death */
    for (int b = 0; b < NP; b++) {
        if (!bodies[b].active) continue;
        for (int i = 0; i < NP; i++) {
            if (human[i] || !pl[i].alive || pl[i].imp) continue;
            for (int j = 0; j < NP; j++) {
                if (j == i || j == bodies[b].victim) continue;
                float dt = pl[i].lastSeen[j] - bodies[b].t;
                if (dt > -9 && dt < 4 && d2(pl[i].lsx[j], pl[i].lsy[j], bodies[b].x, bodies[b].y) < 170 * 170) pl[i].sus[j] += 30;
            }
        }
    }
    float tm = 0.8f;
    {
        int o = rand_alive_except(-1, -1, 0);
        if (o >= 0) { bot_reply(o, rndi(2) ? "SO... WHO IS SUS?" : "ANYONE SEE ANYTHING?", &tm); }
    }
    if (!human[reporter]) {
        sclr();
        if (reportBody >= 0) { sadd("DEAD BODY IN "); sadd(room_name(bodies[reportBody].x, bodies[reportBody].y)); sadd("!"); sadd(" ("); sadd(CNAME[reportBody]); sadd(")"); }
        else sadd("I CALLED A MEETING. WHERE IS EVERYONE?");
        add_msg(reporter, sb, &tm);
    }
    int order[NP];
    for (int i = 0; i < NP; i++) order[i] = i;
    for (int i = NP - 1; i > 0; i--) { int j = rndi(i + 1), t = order[i]; order[i] = order[j]; order[j] = t; }
    for (int k = 0; k < NP; k++) {
        int i = order[k];
        if (human[i] || !pl[i].alive || pl[i].imp) continue;
        int best = -1; float bv = 0;
        for (int j = 0; j < NP; j++) if (j != i && pl[j].alive && pl[i].sus[j] > bv) { bv = pl[i].sus[j]; best = j; }
        sclr();
        if (best >= 0 && bv >= 100) { sadd("I SAW "); sadd(CNAME[best]); sadd(" KILL!!"); add_msg(i, sb, &tm); accuse_all(best, 55, i); }
        else if (best >= 0 && bv >= 25) { sadd(CNAME[best]); sadd(rndi(2) ? " WAS NEAR THE BODY" : " IS SUS"); add_msg(i, sb, &tm); accuse_all(best, 18, i); }
        else if (rndf() < 0.8f) filler(i, &tm);
    }
    for (int k = 0; k < NP; k++) {
        int i = order[k];
        if (human[i] || !pl[i].alive || !pl[i].imp) continue;
        sclr();
        if (pl[i].accused) {
            sadd("NOT ME! I WAS IN "); sadd(rooms[rndi(NROOMS)].name); add_msg(i, sb, &tm);
            int o = rand_alive_except(i, -1, 1);
            if (o >= 0 && rndf() < 0.6f) { sclr(); sadd(CNAME[o]); sadd(" IS THE REAL IMPOSTOR"); add_msg(i, sb, &tm); accuse_all(o, 8, -1); }
        } else if (rndf() < 0.5f) {
            int o = rand_alive_except(i, -1, 1);
            if (o >= 0) { sadd("I THINK "); sadd(CNAME[o]); sadd(" IS SUS"); add_msg(i, sb, &tm); accuse_all(o, 10, -1); }
        } else filler(i, &tm);
    }
}

static void bot_vote(int i) {
    Player *p = &pl[i];
    if (!p->imp) {
        int best = -1; float bv = 0;
        for (int j = 0; j < NP; j++) if (j != i && pl[j].alive && p->sus[j] > bv) { bv = p->sus[j]; best = j; }
        if (best >= 0 && (bv >= 55 || (bv >= 25 && rndf() < 0.55f))) p->vote = best; else p->vote = -1;
    } else {
        int best = -1; float bv = 0;
        for (int j = 0; j < NP; j++) {
            if (!pl[j].alive || pl[j].imp) continue;
            float tot = 0; for (int b = 0; b < NP; b++) if (pl[b].alive && !pl[b].imp) tot += pl[b].sus[j];
            if (tot > bv) { bv = tot; best = j; }
        }
        if (best >= 0 && bv >= 35) p->vote = best;
        else if (rndf() < 0.3f) { int o = rand_alive_except(i, -1, 1); p->vote = o; }
        else p->vote = -1;
    }
}

static void end_voting(void) {
    for (int i = 0; i <= NP; i++) tally[i] = 0;
    for (int i = 0; i < NP; i++) if (pl[i].alive) { if (pl[i].vote >= 0) tally[pl[i].vote]++; else tally[NP]++; }
    int best = -1, bv = 0, tie = 0;
    for (int j = 0; j < NP; j++) { if (tally[j] > bv) { bv = tally[j]; best = j; tie = 0; } else if (tally[j] == bv && bv > 0) tie = 1; }
    ejected = (best >= 0 && !tie && bv > tally[NP]) ? best : (tie ? -2 : -1);
    meetResults = 1; resT = 0;
}

static void meeting_update(float dt) {
    if (meetResults) {
        resT += dt;
        if (resT > 3.5f) { state = ST_EJECT; stT = 0; }
        return;
    }
    for (int i = 0; i < NP; i++) if (!human[i] && pl[i].alive && pl[i].vote == -2 && stT >= pl[i].voteAt) bot_vote(i);
    int all = 1;
    for (int i = 0; i < NP; i++) if (pl[i].alive && pl[i].vote == -2) all = 0;
    if ((all && stT > 6) || stT >= meetDur) end_voting();
}
/* UI: clicks in the meeting screen become events (chat focus is purely local) */
static void meeting_ui(void) {
    if (meetResults || !mclick) return;
    if (in_rect(404, 268, 212, 20)) chatfocus = 1;
    else {
        for (int q = 0; q < 4; q++) {
            int qx = (q & 1) ? 510 : 404, qy = (q >> 1) ? 316 : 294;
            if (in_rect(qx, qy, 106, 18)) chat_quick(q);
        }
        if (pl[ME].alive && pl[ME].vote == -2) {
            for (int i = 0; i < NP; i++) {
                int cx = 30 + (i % 2) * 186, cy = 52 + (i / 2) * 58;
                if (in_rect(cx, cy, 178, 50) && pl[i].alive && i != ME) emit(EV_VOTE, i, 0);
            }
            if (in_rect(30, 292, 120, 26)) emit(EV_VOTE, -1, 0);
        }
    }
}

static void start_report(int who, int body) {
    reporter = who; reportBody = body; splashKind = body >= 0 ? 0 : 1;
    state = ST_SPLASH; stT = 0; mg_on = 0; showMap = 0;
}

static void check_win(void) {
    if (state == ST_OVER) return;
    int imps = alive_imps(), crew = alive_crew();
    if (imps == 0 || tasksDone >= tasksTotal) { winner = 0; state = ST_OVER; stT = 0; }
    else if (imps >= crew) { winner = 1; state = ST_OVER; stT = 0; }
}

/* --------------------------------------------------------------- player */
static int use_target(void) { /* returns: task slot (0..4), 10 = button, 11 = lights, -1 none */
    Player *p = &pl[ME];
    if (p->alive && d2(p->x, p->y, LIGHT_X, LIGHT_Y + 10) < 30 * 30 && lights && !p->imp) return 11;
    if (p->alive && !p->emerg && d2(p->x, p->y, BTN_X, BTN_Y + 6) < 34 * 34) return 10;
    if (!p->imp)
        for (int k = 0; k < NTASK; k++)
            if (!p->tdone[k] && d2(p->x, p->y, (float)st_x(p->tasks[k]), (float)st_y(p->tasks[k])) < 28 * 28) return k;
    return -1;
}
static int kill_target(void) {
    Player *p = &pl[ME];
    if (!p->alive || !p->imp) return -1;
    int best = -1; float bd = 34 * 34;
    for (int j = 0; j < NP; j++) {
        if (!pl[j].alive || pl[j].imp) continue;
        float d = d2(p->x, p->y, pl[j].x, pl[j].y);
        if (d < bd) { bd = d; best = j; }
    }
    return best;
}
static int report_target(void) {
    Player *p = &pl[ME];
    if (!p->alive) return -1;
    for (int b = 0; b < NP; b++)
        if (bodies[b].active && d2(p->x, p->y, bodies[b].x, bodies[b].y) < 60 * 60 && los(p->x, p->y - 8, bodies[b].x, bodies[b].y - 6)) return b;
    return -1;
}

/* UI: keys that only affect this screen, plus the ones that become events */
static void ui_key(int k) {
    if (k == 'M' || k == 9) { showMap = !showMap; return; }
    if (mg_on) { if (k == 27) mg_on = 0; return; }
    if (k == 27) { showMap = 0; return; }
    if (k == 'E' || k == ' ') {
        int u = use_target();
        if (u >= 0 && u < NTASK) { if (!tpend[u]) open_mg(u); }  /* minigames are local; their result is an event */
        else if (u == 10 || u == 11) emit(EV_KEY, 'E', 0);
    } else if (k == 'Q' || k == 'R' || k == 'V' || k == 'L') emit(EV_KEY, k, 0);
}
/* SIM: a key event from player ME (checked again here, so a late or forged event can't do anything illegal) */
static void sim_key(int k) {
    Player *p = &pl[ME];
    if (k == 'E') {
        int u = use_target();
        if (u == 11) lights = 0;
        else if (u == 10) { p->emerg = 1; start_report(ME, -1); }
    } else if (k == 'Q') {
        int t = kill_target();
        if (t >= 0 && p->killcd <= 0) do_kill(ME, t);
    } else if (k == 'R') {
        int b = report_target();
        if (b >= 0) start_report(ME, b);
    } else if (k == 'V') {
        if (p->alive && p->imp && p->ventcd <= 0) {
            int v = near_vent(p->x, p->y, 24);
            if (v >= 0) { int n = next_vent(v); p->x = (float)(vents[n][0] * TS + 8); p->y = (float)(vents[n][1] * TS + 10); p->ventcd = 0.4f; }
        }
    } else if (k == 'L') {
        if (p->alive && p->imp && sabcd <= 0 && !lights) {
            lights = 1; sabcd = 35; fixDelay = 5 + rndf() * 5;
            fixer = -1; float bd = 1e9f;
            for (int j = 0; j < NP; j++) if (!human[j] && pl[j].alive && !pl[j].imp) { float d = d2(pl[j].x, pl[j].y, LIGHT_X, LIGHT_Y); if (d < bd) { bd = d; fixer = j; } }
        }
    }
}

static int human_imp_alive(void) {
    for (int i = 0; i < NP; i++) if (human[i] && pl[i].imp && pl[i].alive) return 1;
    return 0;
}
static void play_update(float dt) {
    gtime += dt;
    for (int i = 0; i < NP; i++) if (pl[i].imp && pl[i].alive) pl[i].killcd -= dt;
    for (int i = 0; i < NP; i++) if (human[i]) pl[i].ventcd -= dt;
    if (sabcd > 0) sabcd -= dt;
    if (fixDelay > 0) fixDelay -= dt;
    /* impostor bots occasionally sabotage the lights (unless a person is playing the impostor) */
    if (!human_imp_alive()) {
        if (sabcd <= 0 && !lights && rndf() < dt * 0.02f && alive_imps() > 0) {
            lights = 1; sabcd = 40; fixDelay = 4 + rndf() * 6; fixer = -1; float bd = 1e9f;
            for (int j = 0; j < NP; j++) if (!human[j] && pl[j].alive && !pl[j].imp) { float d = d2(pl[j].x, pl[j].y, LIGHT_X, LIGHT_Y); if (d < bd) { bd = d; fixer = j; } }
        }
    }
    /* people move from their held keys */
    for (int h = 0; h < NP; h++) {
        if (!human[h]) continue;
        Player *p = &pl[h];
        int k = keys_p[h];
        float dx = 0, dy = 0;
        if (k & 1) dy -= 1; if (k & 2) dy += 1; if (k & 4) dx -= 1; if (k & 8) dx += 1;
        p->moving = dx != 0 || dy != 0;
        if (p->moving) {
            float l = fsq(dx * dx + dy * dy), sp = (p->alive ? 88 : 110) * dt;
            dx = dx / l * sp; dy = dy / l * sp;
            if (p->alive) {
                if (can_stand(p->x + dx, p->y)) p->x += dx;
                if (can_stand(p->x, p->y + dy)) p->y += dy;
            } else {
                p->x += dx; p->y += dy;
                if (p->x < 8) p->x = 8; if (p->y < 24) p->y = 24;
                if (p->x > MW * TS - 8) p->x = MW * TS - 8; if (p->y > MH * TS - 4) p->y = MH * TS - 4;
            }
            if (dx != 0) p->flip = dx < 0;
            p->anim += dt;
        }
    }
    for (int i = 0; i < NP; i++) {
        if (human[i]) continue;
        if (pl[i].imp) { if (pl[i].alive) imp_ai(i, dt); } else crew_ai(i, dt);
        if (state != ST_PLAY) return;
    }
    update_memory(dt);
}

/* -------------------------------------------------------------- rendering */
static u8 vis[32][48];
static int vtx0, vty0;

static void draw_world(void) {
    Player *me = &pl[ME];
    camx = me->x - W / 2; camy = me->y - 8 - H / 2;
    if (camx < 0) camx = 0; if (camy < 0) camy = 0;
    if (camx > MW * TS - W) camx = MW * TS - W; if (camy > MH * TS - H) camy = MH * TS - H;
    int cx = (int)camx, cy = (int)camy;
    int t0x = cx / TS, t0y = cy / TS;
    for (int ty = t0y; ty <= t0y + H / TS + 1 && ty < MH; ty++)
        for (int tx = t0x; tx <= t0x + W / TS + 1 && tx < MW; tx++) {
            int sx = tx * TS - cx, sy = ty * TS - cy;
            if (walk[ty][tx]) {
                int r = roomAt[ty][tx];
                u32 c = r >= 0 ? rooms[r].floor : RGB(96, 100, 110);
                int panel = ((tx >> 1) + (ty >> 1)) & 1;
                if (panel) c = shade(c, 225);
                if ((tx + ty) & 1) c = shade(c, 245);
                frect(sx, sy, TS, TS, c);
                /* panel seams + rivets */
                frect(sx, sy, TS, 1, shade(c, 170));
                frect(sx, sy, 1, TS, shade(c, 170));
                if (((tx * 3 + ty * 5) % 7) == 0) {
                    pset(sx + 3, sy + 3, shade(c, 145)); pset(sx + TS - 4, sy + 3, shade(c, 145));
                    pset(sx + 3, sy + TS - 4, shade(c, 145)); pset(sx + TS - 4, sy + TS - 4, shade(c, 145));
                }
                if (r >= 0 && ty == rooms[r].y && tx == rooms[r].x) frect(sx, sy, TS, TS, shade(rooms[r].floor, 205));
                /* floor accent stripe near room front */
                if (r >= 0 && ty == rooms[r].y + 1 && (tx % 3) != 2) frect(sx, sy + 2, TS, 2, shade(rooms[r].floor, 180));
            } else {
                int near = 0;
                for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) if (twalk(tx + i, ty + j)) near = 1;
                if (twalk(tx, ty + 1) || twalk(tx, ty - 1)) {
                    /* wall run facing a room / corridor */
                    frect(sx, sy, TS, TS, RGB(58, 63, 78));
                    frect(sx, sy, TS, 4, RGB(84, 92, 110));
                    frect(sx, sy + 4, TS, 2, RGB(40, 44, 56));
                    frect(sx, sy + TS - 4, TS, 4, RGB(34, 36, 46));
                    if ((tx % 2) == 0) { frect(sx + TS / 2 - 1, sy + 7, 2, TS - 14, RGB(48, 52, 66)); }
                    if (twalk(tx, ty - 1)) brect(sx, sy + TS - 5, TS, 5, RGB(0, 0, 0), 70);
                } else if (near) {
                    frect(sx, sy, TS, TS, RGB(38, 41, 54));
                    frect(sx, sy, TS, 2, RGB(48, 52, 66));
                } else {
                    frect(sx, sy, TS, TS, RGB(7, 8, 16));
                    int st = (tx * 7 + ty * 13) % 23;
                    if (st == 0) pset(sx + (tx * 5) % 16, sy + (ty * 3) % 16, RGB(150, 160, 200));
                    if (st == 3) { pset(sx + (tx * 3) % 16, sy + (ty * 7) % 16, RGB(90, 100, 150)); }
                }
            }
        }
    /* room labels */
    for (int r = 0; r < NROOMS; r++) {
        int lx = (rooms[r].x * TS + rooms[r].w * TS / 2) - cx, ly = rooms[r].y * TS + 6 - cy;
        int w = twidth(rooms[r].name, 1);
        text(lx - w / 2, ly, rooms[r].name, 1, shade(rooms[r].floor, 170));
    }
    /* room props */
    for (int i = 0; i < NPROP; i++) {
        int px = props[i].x - cx, py = props[i].y - cy;
        if (px < -40 || px > W + 40 || py < -40 || py > H + 40) continue;
        switch (props[i].type) {
        case 0: /* cafeteria table + stools */
            for (int q = 0; q < 4; q++) {
                int ax = (q & 1) ? 13 : -13, ay = (q & 2) ? 12 : -12;
                fcircle(px + ax, py + ay + 4, 5, RGB(150, 158, 170));
                fcircle(px + ax, py + ay + 3, 4, RGB(190, 198, 208));
            }
            fcircle(px, py + 6, 13, RGB(40, 44, 54));
            fcircle(px, py + 4, 12, RGB(170, 178, 190));
            fcircle(px, py + 3, 9, RGB(196, 204, 214));
            fcircle(px, py + 3, 3, RGB(120, 128, 140));
            break;
        case 1: /* medbay bed */
            frect(px - 14, py - 2, 28, 12, RGB(56, 62, 76));
            frect(px - 13, py - 4, 26, 10, RGB(226, 232, 240));
            frect(px - 10, py - 3, 8, 7, RGB(160, 205, 235));
            frect(px - 14, py + 8, 4, 4, RGB(70, 78, 92)); frect(px + 10, py + 8, 4, 4, RGB(70, 78, 92));
            break;
        case 2: { /* reactor core */
            int glow = 3 + (int)(fsin(gtime * 2) * 2);
            fcircle(px, py + 4, 17 + glow, RGB(30, 90, 150));
            fcircle(px, py + 4, 12 + glow, RGB(60, 170, 230));
            fcircle(px, py + 3, 7, RGB(210, 250, 255));
            fcircle(px, py + 3, 3, RGB(255, 255, 255));
            break; }
        case 3: /* engine cylinder */
            frect(px - 11, py - 12, 22, 26, RGB(64, 68, 80));
            frect(px - 9, py - 10, 18, 22, RGB(120, 126, 140));
            frect(px - 9, py - 6, 18, 3, RGB(70, 74, 86));
            frect(px - 9, py + 1, 18, 3, RGB(70, 74, 86));
            fcircle(px, py + 4, 6, RGB(220, 140, 60));
            fcircle(px, py + 4, 3, RGB(255, 230, 150));
            break;
        case 4: /* storage crate */
            frect(px - 9, py - 6, 18, 18, RGB(120, 92, 56));
            frect(px - 8, py - 5, 16, 16, RGB(158, 122, 74));
            orect(px - 9, py - 6, 18, 18, RGB(84, 62, 38));
            dline(px - 6, py - 3, px + 6, py + 9, RGB(116, 88, 52), 2);
            dline(px + 6, py - 3, px - 6, py + 9, RGB(116, 88, 52), 2);
            break;
        case 5: /* O2 plant */
            frect(px - 6, py + 2, 12, 9, RGB(96, 102, 116));
            frect(px - 5, py + 3, 10, 7, RGB(120, 128, 144));
            fcircle(px - 4, py - 3, 6, RGB(52, 130, 70));
            fcircle(px + 4, py - 5, 6, RGB(62, 150, 80));
            fcircle(px, py - 9, 5, RGB(76, 168, 92));
            break;
        case 6: /* admin table */
            frect(px - 16, py - 4, 32, 14, RGB(70, 76, 92));
            frect(px - 15, py - 5, 30, 12, RGB(166, 172, 186));
            frect(px - 11, py - 2, 10, 7, RGB(240, 240, 235));
            frect(px + 1, py, 9, 6, RGB(240, 240, 235));
            break;
        default: /* navigation console */
            frect(px - 7, py - 6, 14, 14, RGB(52, 58, 74));
            frect(px - 6, py - 5, 12, 9, RGB(30, 60, 100));
            frect(px - 5, py - 4, 10, 7, RGB(70, 160, 210));
            frect(px - 4, py - 3, 5, 1, RGB(200, 240, 255));
            if (((int)(gtime * 3) & 1)) pset(px + 4, py - 2, RGB(255, 220, 120));
            break;
        }
    }
    /* vents */
    for (int v = 0; v < NVENT; v++) {
        int sx = vents[v][0] * TS - cx, sy = vents[v][1] * TS + 3 - cy;
        frect(sx, sy, 16, 11, RGB(50, 54, 60)); orect(sx, sy, 16, 11, RGB(120, 126, 134));
        for (int k = 0; k < 3; k++) frect(sx + 2, sy + 2 + k * 3, 12, 1, RGB(20, 20, 24));
    }
    /* stations */
    int ut = (state == ST_PLAY && !mg_on) ? use_target() : -1;
    for (int s = 0; s < NST; s++) {
        int sx = st_x(s) - cx, sy = st_y(s) - 14 - cy;
        int mine = -1;
        if (!me->imp) for (int k = 0; k < NTASK; k++) if (me->tasks[k] == s && !me->tdone[k]) mine = k;
        frect(sx - 7, sy - 6, 14, 12, RGB(52, 56, 66));
        frect(sx - 5, sy - 4, 10, 6, RGB(60, 190, 200));
        frect(sx - 7, sy + 6, 14, 3, RGB(36, 38, 46));
        if (mine >= 0) {
            u32 hc = (ut == mine) ? RGB(255, 255, 80) : RGB(220, 200, 40);
            orect(sx - 9, sy - 8, 18, 18, hc);
            if (ut == mine) orect(sx - 10, sy - 9, 20, 20, hc);
        }
    }
    /* emergency button table */
    { int sx = BTN_X - cx, sy = BTN_Y - cy;
      fcircle(sx, sy, 20, RGB(70, 74, 86)); fcircle(sx, sy, 18, RGB(110, 116, 130));
      fcircle(sx, sy, 7, RGB(60, 60, 60)); fcircle(sx, sy - 1, 6, RGB(220, 30, 30));
      if (ut == 10) { for (int a = 0; a < 64; a++) { float t = a / 64.0f * 6.2831853f; pset(sx + (int)(fsin(t + 1.5707963f) * 22), sy + (int)(fsin(t) * 22), RGB(255, 255, 80)); } }
      int bw2 = twidth("EMERGENCY", 1);
      text(sx - bw2 / 2, sy + 24, "EMERGENCY", 1, ut == 10 ? RGB(255, 255, 120) : RGB(210, 214, 226)); }
    /* lights panel */
    { int sx = LIGHT_X - cx, sy = LIGHT_Y - 6 - cy;
      frect(sx - 8, sy - 8, 16, 16, RGB(80, 80, 60)); frect(sx - 6, sy - 6, 12, 12, lights ? RGB(230, 40, 40) : RGB(230, 200, 60));
      if (ut == 11) orect(sx - 10, sy - 10, 20, 20, RGB(255, 255, 80)); }
}

static int pt_lit(float x, float y) {
    Player *me = &pl[ME];
    if (!me->alive) return 1;
    float r = vision_of(ME);
    if (d2(me->x, me->y, x, y) > r * r) return 0;
    return los(me->x, me->y - 8, x, y - 6);
}

static void draw_entities(void) {
    int cx = (int)camx, cy = (int)camy;
    Player *me = &pl[ME];
    for (int b = 0; b < NP; b++)
        if (bodies[b].active && pt_lit(bodies[b].x, bodies[b].y)) {
            shadow((int)bodies[b].x - cx, (int)bodies[b].y - cy + 3, 15, 5, 90);
            draw_crew((int)bodies[b].x - cx, (int)bodies[b].y - cy, bodies[b].victim, 0, 0, 1, 1);
        }
    int ord[NP], n = 0;
    for (int i = 0; i < NP; i++) {
        if (!pl[i].alive && me->alive) continue;
        if (i != ME && !pt_lit(pl[i].x, pl[i].y)) continue;
        ord[n++] = i;
    }
    for (int a = 1; a < n; a++) { int v = ord[a], b = a - 1; while (b >= 0 && pl[ord[b]].y > pl[v].y) { ord[b + 1] = ord[b]; b--; } ord[b + 1] = v; }
    for (int k = 0; k < n; k++) {
        Player *p = &pl[ord[k]];
        int leg = p->moving ? 1 + ((int)(p->anim * 8) & 1) : 0;
        int bob = (!p->alive) ? (int)(fsin(gtime * 3 + ord[k]) * 2) - 4 : 0;
        if (p->alive) shadow((int)p->x - cx, (int)p->y - cy + 3, 10, 4, 80);
        else shadow((int)p->x - cx, (int)p->y - cy + bob + 2, 11, 4, 50);
        draw_crew((int)p->x - cx, (int)p->y - cy + bob, ord[k], p->flip, leg, p->alive ? 0 : 2, 1);
    }
}

static void draw_darkness(void) {
    Player *me = &pl[ME];
    if (!me->alive) return;
    int cx = (int)camx, cy = (int)camy;
    vtx0 = cx / TS; vty0 = cy / TS;
    float ex = me->x, ey = me->y - 8;
    for (int j = 0; j < 32; j++)
        for (int i = 0; i < 48; i++) {
            int tx = vtx0 + i, ty = vty0 + j;
            float wx = (float)(tx * TS + 8), wy = (float)(ty * TS + 8);
            vis[j][i] = (tx < MW && ty < MH) ? (u8)los(ex, ey, wx, wy) : 0;
        }
    float r = vision_of(ME);
    int r2 = (int)(r * r), ri2 = (int)((r - 18) * (r - 18));
    int pxi = (int)ex, pyi = (int)ey;
    for (int y = 0; y < H; y++) {
        int wy = cy + y, dy = wy - pyi, ty = wy / TS - vty0;
        u32 *row = &fb[y * W];
        for (int x = 0; x < W; x++) {
            int wx = cx + x, dx = wx - pxi;
            int dd = dx * dx + dy * dy;
            int tx = wx / TS - vtx0;
            int lit = (ty >= 0 && ty < 32 && tx >= 0 && tx < 48) ? vis[ty][tx] : 0;
            if (!lit || dd >= r2) row[x] = shade(row[x], 52);
            else if (dd > ri2) { int k = 256 - (dd - ri2) * 204 / (r2 - ri2); row[x] = shade(row[x], k); }
        }
    }
}

static void draw_names(void) {
    int cx = (int)camx, cy = (int)camy;
    Player *me = &pl[ME];
    for (int i = 0; i < NP; i++) {
        if (!pl[i].alive && me->alive) continue;
        if (i != ME && !pt_lit(pl[i].x, pl[i].y)) continue;
        u32 c = RGB(255, 255, 255);
        if (me->imp && pl[i].imp) c = RGB(255, 60, 60);
        if (!pl[i].alive) c = RGB(170, 170, 200);
        const char *nm = i == ME ? "YOU" : CNAME[i];
        int bob = (!pl[i].alive) ? -4 : 0;
        int w = twidth(nm, 1);
        texto((int)pl[i].x - cx - w / 2, (int)pl[i].y - cy - 33 + bob, nm, 1, c);
    }
}

static void panel(int x, int y, int w, int h, int r, int a) {
    (void)r;
    brect(x, y, w, h, RGB(0, 0, 0), a);
}
static void cbtn(int cx, int cy, int r, const char *label, const char *key, int on, u32 col) {
    for (int a = 0; a < 96; a++) {
        float t = (float)a / 96.0f * 6.2831853f;
        int px = cx + (int)(fsin(t + 1.5707963f) * (r - 1));
        int py = cy + (int)(fsin(t) * (r - 1));
        pset(px, py, on ? RGB(248, 248, 244) : RGB(96, 100, 112));
        pset(cx + (int)(fsin(t + 1.5707963f) * (r - 2)), cy + (int)(fsin(t) * (r - 2)), on ? RGB(214, 216, 222) : RGB(72, 76, 86));
    }
    fcircle(cx, cy, r - 3, on ? col : RGB(44, 46, 54));
    fcircle(cx, cy, r - 5, on ? shade(col, 232) : RGB(36, 38, 46));
    textc(cx, cy - 8, label, 1, on ? RGB(24, 26, 32) : RGB(140, 142, 150));
    textc(cx, cy + 3, key, 1, on ? RGB(52, 54, 64) : RGB(112, 114, 122));
}
static void draw_hud(void) {
    Player *me = &pl[ME];
    /* total task bar */
    panel(8, 8, 236, 20, 4, 150);
    text(14, 13, me->imp ? "SABOTAGE" : "TASKS", 1, me->imp ? RGB(255, 120, 120) : RGB(250, 220, 90));
    frect(70, 13, 132, 10, RGB(38, 40, 48));
    int w = tasksTotal ? 128 * tasksDone / tasksTotal : 0;
    frect(72, 15, w, 6, RGB(86, 214, 110));
    sclr(); saddi(tasksDone); sadd("/"); saddi(tasksTotal);
    text(234 - twidth(sb, 1), 13, sb, 1, RGB(235, 238, 244));
    /* task list */
    int listH = 20 + NTASK * 11 + (me->imp ? 11 : 0);
    brect(8, 32, 232, listH, RGB(8, 10, 16), 150);
    orect(8, 32, 232, listH, RGB(64, 70, 84));
    text(14, 38, me->imp ? "FAKE TASKS" : "TASK LIST", 1, me->imp ? RGB(255, 120, 120) : RGB(250, 220, 90));
    frect(14, 47, 220, 1, RGB(70, 76, 90));
    for (int k = 0; k < NTASK; k++) {
        const Station *s = &st[me->tasks[k]];
        int y = 51 + k * 11;
        if (me->tdone[k]) {
            frect(14, y + 2, 6, 6, RGB(70, 200, 100));
            frect(15, y + 4, 2, 2, RGB(255, 255, 255)); frect(17, y + 3, 3, 2, RGB(255, 255, 255));
        } else {
            frect(14, y + 2, 6, 6, me->imp ? RGB(200, 80, 80) : RGB(245, 215, 70));
            if (me->imp) frect(15, y + 4, 4, 2, RGB(80, 20, 20));
        }
        sclr(); sadd(rooms[s->room].name); sadd(": "); sadd(s->name);
        u32 c = me->tdone[k] ? RGB(110, 220, 130) : RGB(236, 238, 244);
        if (me->imp) c = RGB(220, 196, 196);
        text(24, y, sb, 1, c);
        if (me->tdone[k]) frect(24, y + 3, twidth(sb, 1), 1, RGB(80, 200, 110));
    }
    if (me->imp) {
        frect(14, 51 + NTASK * 11 + 3, 220, 1, RGB(100, 40, 40));
        sclr(); sadd("IMPOSTORS LEFT: "); saddi(alive_imps());
        text(14, 54 + NTASK * 11, sb, 1, RGB(255, 120, 120));
    }
    /* room name */
    sclr(); sadd(room_name(me->x, me->y));
    int rw = twidth(sb, 2);
    brect(W / 2 - rw / 2 - 8, 8, rw + 16, 20, RGB(8, 10, 16), 150);
    texto(W / 2 - rw / 2, 13, sb, 2, RGB(255, 255, 255));
    /* map button */
    frect(W - 76, 8, 68, 24, RGB(14, 16, 24)); orect(W - 76, 8, 68, 24, RGB(96, 104, 120));
    frect(W - 70, 14, 14, 12, RGB(70, 90, 130)); frect(W - 68, 16, 10, 8, RGB(140, 180, 230));
    dline(W - 70, 14, W - 68, 20, RGB(60, 70, 90), 1);
    text(W - 50, 17, "MAP M", 1, RGB(230, 232, 240));
    /* sabotage alert */
    if (lights) {
        int blink = ((int)(gtime * 4) & 1);
        frect(W / 2 - 100, 30, 200, 17, blink ? RGB(170, 24, 24) : RGB(110, 16, 16));
        orect(W / 2 - 100, 30, 200, 17, RGB(255, 150, 150));
        textc(W / 2, 35, "LIGHTS SABOTAGED! FIX IN ELECTRICAL", 1, RGB(255, 255, 255));
    }
    if (!me->alive) textc(W / 2, H - 20, "GHOST - FINISH YOUR TASKS", 1, RGB(190, 196, 255));
    /* action buttons, Among Us style */
    int ut = use_target();
    cbtn(604, 316, 22, "USE", "E", ut >= 0 && !mg_on, RGB(220, 224, 232));
    if (me->alive) cbtn(604, 258, 22, "REPORT", "R", report_target() >= 0, RGB(240, 180, 70));
    if (me->imp && me->alive) {
        sclr(); if (me->killcd > 0) { saddi((int)me->killcd + 1); sadd("S"); } else sadd("Q");
        cbtn(542, 316, 22, "KILL", sb, kill_target() >= 0 && me->killcd <= 0, RGB(230, 66, 66));
        cbtn(542, 258, 22, "VENT", "V", near_vent(me->x, me->y, 24) >= 0, RGB(150, 180, 210));
        sclr(); if (sabcd > 0) { saddi((int)sabcd + 1); sadd("S"); } else sadd("L");
        cbtn(480, 316, 22, "LIGHTS", sb, sabcd <= 0 && !lights, RGB(240, 200, 80));
    }
}

static void draw_minimap(void) {
    brect(0, 0, W, H, RGB(0, 0, 0), 150);
    int ox = (W - MW * 5) / 2, oy = (H - MH * 5) / 2;
    frect(ox - 6, oy - 6, MW * 5 + 12, MH * 5 + 12, RGB(20, 40, 80));
    for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++)
        if (walk[y][x]) frect(ox + x * 5, oy + y * 5, 5, 5, roomAt[y][x] >= 0 ? RGB(90, 140, 200) : RGB(70, 110, 160));
    for (int r = 0; r < NROOMS; r++)
        textc(ox + (rooms[r].x + rooms[r].w / 2) * 5, oy + (rooms[r].y + rooms[r].h / 2) * 5 - 3, rooms[r].name, 1, RGB(255, 255, 255));
    Player *me = &pl[ME];
    if (!me->imp) for (int k = 0; k < NTASK; k++) if (!me->tdone[k]) {
        int s = me->tasks[k]; frect(ox + st[s].tx * 5 - 2, oy + st[s].ty * 5 - 2, 6, 6, RGB(255, 230, 40));
    }
    if (me->imp) for (int v = 0; v < NVENT; v++) frect(ox + vents[v][0] * 5, oy + vents[v][1] * 5, 4, 3, RGB(40, 40, 40));
    fcircle(ox + (int)(me->x / TS * 5), oy + (int)(me->y / TS * 5), 4, COL[ME]);
    orect(ox - 6, oy - 6, MW * 5 + 12, MH * 5 + 12, RGB(200, 220, 255));
    textc(W / 2, oy - 18, "SHIP MAP  (M TO CLOSE)", 1, RGB(255, 255, 255));
}

static void draw_stars(float spd) {
    clear(RGB(4, 4, 14));
    for (int i = 0; i < 140; i++) {
        float x = sx_[i] - stT * spd * ss_[i];
        int xi = fdiv((int)x, 1) % W; if (xi < 0) xi += W;
        u32 c = shade(RGB(255, 255, 255), (int)(90 + 160 * ss_[i] / 3.0f));
        pset(xi, (int)sy_[i], c);
        if (ss_[i] > 2.4f) pset(xi + 1, (int)sy_[i], c);
    }
}

static void draw_title(void) {
    draw_stars(24);
    /* drifting beans */
    for (int i = 1; i < NP; i++) {
        float t = gtime * 0.22f + i * 0.9f;
        int x = (int)(fsin(t * 0.7f + i) * 285 + 320), y = (int)(fsin(t * 0.5f + i * 2) * 150 + 190);
        if (x > 70 && x < W - 70 && y > 60 && y < 268) continue;
        draw_crew(x, y, i, i & 1, 0, 0, 2);
    }
    /* logo */
    int size = 7;
    int wA = twidth("AMONG", size), wC = twidth("C", size);
    int total = wA + 18 + wC, sx = W / 2 - total / 2;
    text(sx - 4, 66, "AMONG", size, RGB(0, 0, 0));
    text(sx + wA + 14, 66, "C", size, RGB(0, 0, 0));
    text(sx - 3, 64, "AMONG", size, RGB(70, 10, 12));
    text(sx + wA + 15, 64, "C", size, RGB(70, 10, 12));
    text(sx, 60, "AMONG", size, RGB(240, 244, 250));
    text(sx + wA + 18, 60, "C", size, RGB(222, 38, 42));
    frect(sx, 118, total, 3, RGB(220, 36, 40));
    for (int i = 0; i < 18; i++) frect(sx + i * total / 18, 121, total / 36, 2, i < 9 ? RGB(120, 30, 34) : RGB(70, 20, 24));
    textc(W / 2, 134, "AN AMONG US CLONE WRITTEN IN C", 1, RGB(200, 212, 232));
    /* mascot */
    int bob = (int)(fsin(gtime * 2.2f) * 3);
    draw_crew(W / 2, 224 + bob, 0, 0, ((int)(gtime * 5) & 1) + 1, 0, 3);
    /* impostor count */
    int px = W / 2 - 132;
    frect(px, 272, 264, 26, RGB(18, 20, 30)); orect(px, 272, 264, 26, RGB(90, 96, 116));
    text(px + 10, 281, "IMPOSTORS", 1, RGB(255, 140, 140));
    for (int i = 0; i < 2; i++) {
        int on = numImp == i + 1;
        int bx = px + 88 + i * 40;
        frect(bx, 276, 34, 18, on ? RGB(210, 40, 40) : RGB(42, 44, 54));
        orect(bx, 276, 34, 18, on ? RGB(255, 200, 200) : RGB(92, 96, 108));
        sclr(); saddi(i + 1);
        textc(bx + 17, 282, sb, 1, on ? RGB(255, 255, 255) : RGB(150, 152, 164));
    }
    text(px + 176, 281, "1 / 2", 1, RGB(150, 154, 170));
    if ((int)(gtime * 2) & 1) textc(W / 2, 304, "PRESS ENTER OR CLICK TO PLAY", 2, RGB(255, 255, 255));
    textc(W / 2, 330, "MOVE WASD/ARROWS  |  USE E  |  REPORT R  |  MAP M  |  MEETING CHAT BY TYPING", 1, RGB(150, 160, 184));
}

static void draw_reveal(void) {
    clear(RGB(0, 0, 0));
    Player *me = &pl[ME];
    if (stT < 1.2f) { textc(W / 2, 150, "SHHHHHHH!", 6, RGB(230, 40, 40)); return; }
    u32 c = me->imp ? RGB(240, 40, 40) : RGB(120, 200, 255);
    for (int y = 0; y < 120; y++) brect(0, 200 + y, W, 1, c, imax(0, 90 - y));
    textc(W / 2, 50, me->imp ? "IMPOSTOR" : "CREWMATE", 6, c);
    sclr();
    if (me->imp) { sadd(numImp > 1 ? "KILL THE CREW WITH YOUR PARTNER" : "KILL THE CREW. DONT GET CAUGHT"); }
    else { sadd("THERE "); sadd(numImp > 1 ? "ARE " : "IS "); saddi(numImp); sadd(numImp > 1 ? " IMPOSTORS" : " IMPOSTOR"); sadd(" AMONG US"); }
    textc(W / 2, 110, sb, 2, RGB(255, 255, 255));
    int n = 0, list[NP];
    for (int i = 0; i < NP; i++) if (i == ME || (me->imp ? pl[i].imp : 1)) list[n++] = i;
    for (int k = 0; k < n; k++) {
        int x = W / 2 + (k - (n - 1) / 2.0f) * (me->imp ? 90 : 62);
        draw_crew(x, 290 - (list[k] == ME ? 10 : 0), list[k], x > W / 2, 0, 0, list[k] == ME ? 4 : 2);
    }
}

static void draw_splash(void) {
    int pulse = (int)(fsin(stT * 12) * 40);
    clear(splashKind == 0 ? RGB(110 + pulse, 10, 10) : RGB(20, 60 + pulse / 2, 140));
    for (int i = 0; i < 12; i++) frect(0, 40 + i * 26, W, 6, shade(splashKind == 0 ? RGB(160, 20, 20) : RGB(40, 90, 190), 200));
    textc(W / 2, 100, splashKind == 0 ? "DEAD BODY" : "EMERGENCY", 7, RGB(255, 255, 255));
    textc(W / 2, 170, splashKind == 0 ? "REPORTED" : "MEETING", 5, RGB(255, 230, 230));
    if (splashKind == 0) draw_crew(W / 2 - 60, 320, reportBody, 0, 0, 1, 3);
    draw_crew(W / 2 + 60, 320, reporter, 1, 0, 0, 3);
}

static void draw_killed(void) {
    clear(RGB(20, 0, 0));
    for (int i = 0; i < 20; i++) frect(0, i * 18, W, 9, RGB(40, 4, 4));
    float t = killT;
    int kx = (int)(200 + (t < 0.6f ? t * 150 : 90));
    draw_crew(kx, 260, killerOfMe, 0, 0, 0, 5);
    draw_crew(430, 260, ME, 1, 0, t > 0.7f ? 1 : 0, 5);
    if (t > 0.5f && t < 0.9f) brect(0, 0, W, H, RGB(255, 255, 255), 120);
    textc(W / 2, 40, "YOU WERE KILLED", 4, RGB(255, 60, 60));
    sclr(); sadd("BY "); sadd(CNAME[killerOfMe]);
    if (t > 1) textc(W / 2, 300, sb, 2, RGB(255, 255, 255));
}

static void draw_meeting(void) {
    clear(RGB(14, 18, 34));
    /* space backdrop */
    for (int i = 0; i < 70; i++) pset((i * 97) % W, (i * 53) % H, RGB(90, 110, 160));
    frect(12, 8, 376, H - 16, RGB(58, 72, 104));
    frect(16, 12, 368, H - 24, RGB(196, 210, 228));
    /* header */
    frect(16, 12, 368, 30, RGB(150, 30, 34));
    textc(200, 22, "WHO IS THE IMPOSTOR?", 2, RGB(255, 255, 255));
    for (int i = 0; i < NP; i++) {
        int cx = 26 + (i % 2) * 182, cy = 50 + (i / 2) * 58;
        int hov = in_rect(cx, cy, 174, 50) && pl[i].alive && i != ME && pl[ME].alive && pl[ME].vote == -2 && !meetResults;
        u32 bg = !pl[i].alive ? RGB(150, 152, 160) : hov ? RGB(255, 252, 205) : RGB(240, 244, 250);
        frect(cx + 1, cy + 2, 174, 50, RGB(150, 160, 180));
        frect(cx, cy, 174, 50, bg); orect(cx, cy, 174, 50, RGB(92, 104, 128));
        if (pl[ME].vote == i) orect(cx + 1, cy + 1, 172, 48, RGB(48, 168, 64));
        draw_crew(cx + 20, cy + 44, i, 0, 0, pl[i].alive ? 0 : 1, 2);
        text(cx + 44, cy + 7, i == ME ? "YOU" : CNAME[i], 2, pl[i].alive ? RGB(28, 30, 40) : RGB(78, 78, 88));
        if (!pl[i].alive) {
            dline(cx + 5, cy + 4, cx + 35, cy + 44, RGB(210, 30, 30), 3);
            dline(cx + 35, cy + 4, cx + 5, cy + 44, RGB(210, 30, 30), 3);
        }
        if (pl[ME].imp && pl[i].imp) text(cx + 44, cy + 27, "IMPOSTOR", 1, RGB(196, 28, 28));
        if (pl[i].alive && pl[i].vote != -2 && !meetResults) {
            frect(cx + 112, cy + 30, 58, 14, RGB(56, 158, 72));
            text(cx + 116, cy + 34, "I VOTED", 1, RGB(255, 255, 255));
        }
        if (meetResults) {
            int n = 0;
            for (int v = 0; v < NP; v++) if (pl[v].alive && pl[v].vote == i) {
                frect(cx + 44 + n * 12, cy + 34, 10, 10, COL[v]); orect(cx + 44 + n * 12, cy + 34, 10, 10, RGB(0, 0, 0)); n++;
            }
        }
    }
    /* skip vote */
    int sh = in_rect(30, 292, 120, 26) && pl[ME].alive && pl[ME].vote == -2 && !meetResults;
    frect(30, 292, 120, 26, sh ? RGB(255, 252, 205) : RGB(240, 244, 250)); orect(30, 292, 120, 26, RGB(92, 104, 128));
    textc(90, 301, pl[ME].vote == -1 ? "SKIPPED" : "SKIP VOTE", 1, RGB(30, 30, 40));
    if (meetResults) {
        int n = 0;
        for (int v = 0; v < NP; v++) if (pl[v].alive && pl[v].vote < 0) { frect(160 + n * 12, 300, 10, 10, COL[v]); n++; }
    }
    sclr();
    if (meetResults) sadd("VOTING RESULTS");
    else { sadd("VOTING ENDS IN "); saddi((int)(meetDur - stT) + 1); sadd("S"); }
    text(160, 296, sb, 1, RGB(46, 46, 66));
    if (!pl[ME].alive) text(160, 308, "GHOSTS CANNOT VOTE", 1, RGB(140, 40, 40));
    else if (pl[ME].imp) text(160, 308, "VOTE OUT THE CREW", 1, RGB(150, 30, 30));
    else if (pl[ME].vote == -2 && !meetResults) text(160, 308, "CLICK A PLAYER TO VOTE", 1, RGB(34, 96, 46));
    else text(160, 308, "WAITING FOR THE CREW...", 1, RGB(70, 70, 90));

    /* chat panel */
    int bx = 398, by = 12, bw = 230, bh = H - 24;
    frect(bx + 2, by + 3, bw, bh, RGB(20, 26, 44));
    frect(bx, by, bw, bh, RGB(248, 248, 244)); orect(bx, by, bw, bh, RGB(150, 170, 196));
    frect(bx + 1, by + 1, bw - 2, 22, RGB(64, 88, 132));
    text(bx + 8, by + 7, "CHAT", 1, RGB(255, 255, 255));
    text(bx + bw - 92, by + 7, "TYPE + ENTER", 1, RGB(190, 210, 240));
    int top = by + 27, bottom = by + 250;
    int shown = 0; for (int i = 0; i < nmsg; i++) if (msgs[i].t <= stT) shown++;
    int y = bottom;
    for (int i = shown - 1; i >= 0; i--) {
        const char *t = msgs[i].txt;
        int len = slen(t), per = 31, lines = (len + per - 1) / per;
        int mine = msgs[i].who == ME;
        int hgt = 12 + lines * 10 + 5;
        if (y - hgt < top) break;
        y -= hgt;
        if (i == shown - 1) { brect(bx + 4, y + 1, bw - 8, hgt - 2, RGB(255, 238, 170), 200); }
        frect(bx + 8, y + 4, 6, 6, mine ? RGB(40, 140, 70) : COL[msgs[i].who]);
        u32 nameCol = (msgs[i].who == 5 || msgs[i].who == 7) ? RGB(120, 120, 40) : COL[msgs[i].who];
        text(bx + 18, y + 3, mine ? "YOU" : CNAME[msgs[i].who], 1, nameCol);
        for (int l = 0; l < lines; l++) {
            char line[34]; int n = 0;
            for (int c = l * per; c < len && n < per; c++) line[n++] = t[c];
            line[n] = 0;
            text(bx + 18, y + 13 + l * 10, line, 1, RGB(26, 26, 36));
        }
    }
    if (shown == 0) text(bx + 10, bottom - 14, "NO MESSAGES YET...", 1, RGB(140, 140, 150));
    /* input field */
    int ix = bx + 6, iy = by + 256, iw = bw - 12, ih = 20;
    frect(ix, iy, iw, ih, chatfocus ? RGB(255, 255, 255) : RGB(232, 236, 242));
    orect(ix, iy, iw, ih, chatfocus ? RGB(52, 120, 200) : RGB(140, 150, 170));
    if (meetResults) {
        text(ix + 5, iy + 7, "CHAT CLOSED", 1, RGB(150, 150, 160));
    } else if (chatlen == 0 && !chatfocus) {
        text(ix + 5, iy + 7, "CLICK OR TYPE TO CHAT...", 1, RGB(130, 134, 146));
    } else {
        text(ix + 5, iy + 7, chatbuf, 1, RGB(24, 26, 36));
        if (chatfocus && ((int)(gtime * 2) & 1)) frect(ix + 5 + chatlen * 6, iy + 5, 2, 11, RGB(24, 26, 36));
    }
    /* quick phrases */
    for (int q = 0; q < 4; q++) {
        int qx = (q & 1) ? bx + 112 : bx + 6, qy = (q >> 1) ? by + 304 : by + 282;
        int qh = in_rect(qx, qy, 106, 18) && !meetResults;
        frect(qx, qy, 106, 18, qh ? RGB(255, 244, 190) : RGB(226, 232, 240));
        orect(qx, qy, 106, 18, RGB(140, 152, 172));
        textc(qx + 53, qy + 6, QUICK[q], 1, RGB(40, 44, 60));
    }
}

static void draw_eject(void) {
    draw_stars(60);
    /* empty space, ship already far away */
    brect(200, 0, 432, H, RGB(0, 0, 0), 60);
    if (ejected >= 0) {
        float t = stT;
        int x = (int)(-60 + t * 190);
        int y = 180 + (int)(fsin(t * 2.2f) * 14 - t * 6);
        draw_crew(x, y, ejected, 0, ((int)(t * 6) & 1) + 1, 0, 3);
    }
    /* message box */
    int w = 420, x0 = W / 2 - w / 2;
    frect(x0, 108, w, 68, RGB(16, 18, 30)); orect(x0, 108, w, 68, RGB(70, 80, 110));
    frect(x0, 108, w, 3, RGB(150, 30, 34));
    const char *name;
    if (ejected == -1) name = "NO ONE";
    else if (ejected == -2) name = "NO ONE (TIE)";
    else name = ejected == ME ? "YOU" : CNAME[ejected];
    sclr(); sadd(name); sadd(ejected >= 0 ? (pl[ejected].imp ? " WAS THE IMPOSTOR" : " WAS NOT THE IMPOSTOR") : " WAS EJECTED");
    int n = (int)(stT * 16); if (n > slen(sb)) n = slen(sb);
    char part[96]; for (int i = 0; i < n; i++) part[i] = sb[i]; part[n] = 0;
    textc(W / 2, 120, part, 2, ejected >= 0 && pl[ejected].imp ? RGB(255, 90, 90) : RGB(255, 255, 255));
    if (ejected >= 0) { frect(x0 + 16, 150, 24, 10, COL[ejected]); orect(x0 + 16, 150, 24, 10, RGB(220, 220, 230)); }
    if (stT > 2.2f) {
        int imps = alive_imps() - ((ejected >= 0 && pl[ejected].imp) ? 1 : 0);
        sclr(); saddi(imps); sadd(imps == 1 ? " IMPOSTOR REMAINS" : " IMPOSTORS REMAIN");
        textc(W / 2, 190, sb, 1, RGB(200, 206, 224));
        sclr(); saddi(alive_crew()); sadd(" CREWMATES REMAIN");
        textc(W / 2, 202, sb, 1, RGB(160, 168, 190));
    }
    if (stT > 4.6f && ((int)(gtime * 2) & 1)) textc(W / 2, 330, "RETURNING TO THE SHIP...", 1, RGB(150, 160, 184));
}

static void draw_over(void) {
    Player *me = &pl[ME];
    int win = (winner == 1) == (me->imp != 0);
    clear(RGB(0, 0, 0));
    u32 c = win ? RGB(80, 160, 255) : RGB(240, 40, 40);
    for (int y = 0; y < 140; y++) brect(0, 180 + y, W, 1, c, imax(0, 100 - y));
    textc(W / 2, 40, win ? "VICTORY" : "DEFEAT", 7, c);
    textc(W / 2, 104, winner ? "IMPOSTORS WIN" : (tasksDone >= tasksTotal ? "CREWMATES WIN - TASKS DONE" : "CREWMATES WIN"), 2, RGB(255, 255, 255));
    int n = 0, list[NP];
    for (int i = 0; i < NP; i++) if ((pl[i].imp != 0) == (winner == 1)) list[n++] = i;
    for (int k = 0; k < n; k++) {
        int x = W / 2 + (int)((k - (n - 1) / 2.0f) * 64);
        draw_crew(x, 280, list[k], x > W / 2, 0, pl[list[k]].alive ? 0 : 2, 2);
        textc(x, 290, CNAME[list[k]], 1, pl[list[k]].imp ? RGB(255, 80, 80) : RGB(220, 220, 255));
    }
    if (stT > 1.5f && ((int)(gtime * 2) & 1)) textc(W / 2, 326, "PRESS ENTER OR CLICK TO CONTINUE", 1, RGB(220, 220, 220));
}

/* ------------------------------------------------------------- exports */
EXPORT("init") void init(u32 seed) {
    rs = seed ? seed : 1234567;
    build_map();
    for (int i = 0; i < 140; i++) { sx_[i] = rndf() * W; sy_[i] = rndf() * H; ss_[i] = 0.3f + rndf() * 2.7f; }
    state = ST_TITLE; stT = 0;
    memset(pl, 0, sizeof(pl));
}
EXPORT("fb_ptr") u32 *fb_ptr(void) { return fb; }
EXPORT("fb_w") int fb_w(void) { return W; }
EXPORT("fb_h") int fb_h(void) { return H; }
EXPORT("set_keys") void set_keys(int k) { keys = k; }
EXPORT("key_press") void key_press(int k) { if (k >= 'a' && k <= 'z') k -= 32; if (nkq < 16) kq[nkq++] = k; }
EXPORT("mouse_move") void mouse_move(int x, int y) { mx = x; my = y; }
EXPORT("mouse_button") void mouse_button(int down) { if (down) { mdown = 1; mclick = 1; } else { mdown = 0; mrel = 1; } }
EXPORT("game_state") int game_state(void) { return state; }
EXPORT("chat_count") int chat_count(void) { return nmsg; }
EXPORT("kill_count") int kill_count(void) { return killCount; }
EXPORT("dbg_hunt") int dbg_hunt(void) {
    for (int i = 0; i < NP; i++) if (pl[i].alive && pl[i].imp) {
        if (pl[i].bs != 3) return 999999;
        return (pl[i].plen << 8) | (pl[i].target << 4) | (pl[i].target >= 0 && pl[pl[i].target].alive ? 1 : 0);
    }
    return 999999;
}
EXPORT("dbg_imp_bs") int dbg_imp_bs(void) {
    for (int i = 0; i < NP; i++) if (pl[i].alive && pl[i].imp) return pl[i].bs;
    return -1;
}
EXPORT("dbg_imp_cd") int dbg_imp_cd(void) {
    for (int i = 0; i < NP; i++) if (pl[i].alive && pl[i].imp) return (int)(pl[i].killcd * 100.0f);
    return -100;
}
EXPORT("task_resolved") int task_resolved(void) { return tasksDone; }

/* ---- one fixed simulation step: deterministic, identical on every machine ---- */
EXPORT("step") void step(void) {
    const float dt = 1.0f / 60.0f;
    int saved = me_cur; me_cur = 0;
    stT += dt;
    if (state != ST_PLAY) gtime += dt;
    switch (state) {
    case ST_REVEAL: if (stT > 4.5f) { state = ST_PLAY; stT = 0; } break;
    case ST_PLAY: play_update(dt); break;
    case ST_SPLASH: if (stT > 2.2f) start_meeting(); break;
    case ST_MEETING: meeting_update(dt); break;
    case ST_EJECT:
        if (stT > 5.5f) {
            if (ejected >= 0) pl[ejected].alive = 0;
            state = ST_PLAY; stT = 0;
            check_win();
            if (state == ST_PLAY) place_round();
        }
        break;
    default: break;
    }
    me_cur = saved;
}

/* ---- per-frame local UI: keys, mouse, minigames, chat typing (never touches the simulation) ---- */
static int startReq, overReq;
EXPORT("ui_frame") void ui_frame(float dt) {
    if (dt > 0.05f) dt = 0.05f;
    me_cur = LOC;
    if (killShow) { killT += dt; if (killT > 2.6f) killShow = 0; }
    int enter = 0;
    for (int i = 0; i < nkq; i++) {
        int k = kq[i];
        if (state == ST_MEETING) {
            if (meetResults) continue;
            if (k == 8) { if (chatlen > 0) chatbuf[--chatlen] = 0; }
            else if (k == 13) { if (chatlen > 0) chat_send(); else chatfocus = 1; }
            else if (k == 27) chatfocus = 0;
            else if (k >= 32 && k <= 95) chat_addch(k);
        } else if (state == ST_PLAY) ui_key(k);
        else if (k == 13 || k == ' ') enter = 1;
        if (state == ST_TITLE && k == '1') numImp = 1;
        if (state == ST_TITLE && k == '2') numImp = 2;
    }
    nkq = 0;
    switch (state) {
    case ST_TITLE:
        if (mclick) {
            int px = W / 2 - 132;
            if (in_rect(px + 88, 276, 34, 18)) numImp = 1;
            else if (in_rect(px + 128, 276, 34, 18)) numImp = 2;
            else startReq = 1;
        } else if (enter) startReq = 1;
        break;
    case ST_PLAY: if (mg_on) mg_update(dt); break;
    case ST_MEETING: meeting_ui(); break;
    case ST_OVER: if (stT > 1.5f && (enter || mclick)) overReq = 1; break;
    default: break;
    }
    mclick = 0; mrel = 0;
}

/* ---- the page feeds people's input in, tick by tick ---- */
EXPORT("net_start") void net_start(u32 seed, int mask, int nimp, int loc) {
    for (int i = 0; i < NP; i++) { human[i] = (mask >> i) & 1; keys_p[i] = 0; }
    LOC = loc; me_cur = loc; nout = 0; startReq = 0; overReq = 0;
    chatlen = 0; chatbuf[0] = 0; chatfocus = 0; nmsg = 0; meetResults = 0;
    numImp = nimp < 1 ? 1 : (nimp > 2 ? 2 : nimp);
    rs = seed ? seed : 1234567;
    new_game();
}
EXPORT("seed_local") void seed_local(u32 s) { lrs = s ? s : 88172645u; }
EXPORT("apply_keys") void apply_keys(int h, int mask) { if (h >= 0 && h < NP && human[h]) keys_p[h] = mask & 15; }
EXPORT("apply_event") void apply_event(int h, int type, int arg, const char *txt) {
    if (h < 0 || h >= NP) return;
    int saved = me_cur; me_cur = h;
    if (type == EV_DROP) {
        if (human[h]) { human[h] = 0; keys_p[h] = 0; reset_bot_state(h); }
    } else if (human[h]) {
        if (type == EV_KEY) {
            if (state == ST_PLAY && (arg == 'E' || arg == 'Q' || arg == 'R' || arg == 'V' || arg == 'L')) sim_key(arg);
        } else if (type == EV_VOTE) {
            if (state == ST_MEETING && !meetResults && pl[h].alive && pl[h].vote == -2 &&
                (arg == -1 || (arg >= 0 && arg < NP && arg != h && pl[arg].alive))) pl[h].vote = arg;
        } else if (type == EV_CHAT) {
            if (state == ST_MEETING && !meetResults && txt) {
                char cb[44]; int n = 0;
                while (txt[n] && n < 40) { char c = txt[n]; if (c >= 'a' && c <= 'z') c -= 32; if (c < 32 || c > 95) c = '?'; cb[n++] = c; }
                cb[n] = 0;
                sim_chat(cb);
            }
        } else if (type == EV_TASK) {
            if (state == ST_PLAY && !pl[h].imp && arg >= 0 && arg < NTASK && !pl[h].tdone[arg]) { pl[h].tdone[arg] = 1; tasksDone++; check_win(); }
        }
    }
    me_cur = saved;
}
static char evbuf[64];
EXPORT("ev_buf") char *ev_buf(void) { return evbuf; }
EXPORT("out_count") int out_count(void) { return nout; }
EXPORT("out_type") int out_type(int i) { return (i >= 0 && i < nout) ? outq[i].type : 0; }
EXPORT("out_arg") int out_arg(int i) { return (i >= 0 && i < nout) ? outq[i].arg : 0; }
EXPORT("out_txt") const char *out_txt(int i) { return (i >= 0 && i < nout) ? outq[i].txt : ""; }
EXPORT("out_clear") void out_clear(void) { nout = 0; }
EXPORT("local_keys") int local_keys(void) { return (mg_on || state != ST_PLAY) ? 0 : (keys & 15); }
EXPORT("take_start") int take_start(void) { int r = startReq ? numImp : 0; startReq = 0; return r; }
EXPORT("take_over") int take_over(void) { int r = overReq; overReq = 0; return r; }
EXPORT("set_human") void set_human(int h, int v) { if (h >= 0 && h < NP) human[h] = v ? 1 : 0; }
EXPORT("winner_side") int winner_side(void) { return winner; }
/* bit0: my side won, bit1: I was an impostor, bit2: I'm alive */
EXPORT("over_info") int over_info(void) {
    int imp = pl[LOC].imp != 0;
    return (((winner == 1) == imp) ? 1 : 0) | (imp ? 2 : 0) | (pl[LOC].alive ? 4 : 0);
}
EXPORT("my_tasks_done") int my_tasks_done(void) { int n = 0; for (int k = 0; k < NTASK; k++) n += pl[LOC].tdone[k] ? 1 : 0; return n; }
/* a hash of everything that matters, to catch two machines drifting apart */
EXPORT("sim_hash") u32 sim_hash(void) {
    u32 h = 2166136261u;
#define MIXV(v) do { h ^= (u32)(v); h *= 16777619u; } while (0)
    MIXV(state); MIXV((int)(stT * 100)); MIXV(tasksDone); MIXV(rs); MIXV(killCount); MIXV(lights); MIXV(meetResults); MIXV(nmsg);
    for (int i = 0; i < NP; i++) {
        MIXV((int)(pl[i].x * 16)); MIXV((int)(pl[i].y * 16)); MIXV(pl[i].alive); MIXV(pl[i].imp); MIXV(pl[i].vote);
        MIXV(human[i]); MIXV(pl[i].bs); MIXV(pl[i].tdone[0] | (pl[i].tdone[1] << 1) | (pl[i].tdone[2] << 2) | (pl[i].tdone[3] << 3) | (pl[i].tdone[4] << 4));
    }
    return h;
}

EXPORT("render") void render(void) {
    me_cur = LOC;
    switch (state) {
    case ST_TITLE: draw_title(); break;
    case ST_REVEAL: draw_reveal(); break;
    case ST_PLAY:
        draw_world(); draw_entities(); draw_darkness(); draw_names(); draw_hud();
        if (showMap) draw_minimap();
        if (mg_on) mg_draw();
        if (killShow) draw_killed();
        break;
    case ST_SPLASH: draw_splash(); break;
    case ST_KILLED: draw_killed(); break;
    case ST_MEETING: draw_meeting(); break;
    case ST_EJECT: draw_eject(); break;
    case ST_OVER: draw_over(); break;
    }
}

/* debug: returns number of map objects placed on non-walkable tiles */
EXPORT("validate") int validate(void) {
    int bad = 0;
    for (int s = 0; s < NST; s++) if (!can_stand((float)st_x(s), (float)st_y(s))) bad++;
    for (int v = 0; v < NVENT; v++) if (!twalk(vents[v][0], vents[v][1])) bad += 100;
    if (!can_stand(LIGHT_X, LIGHT_Y + 12)) bad += 1000;
    i16 tmp[MAXPATH];
    for (int s = 1; s < NST; s++) if (!find_path(st[0].tx, st[0].ty, st[s].tx, st[s].ty, tmp)) bad += 10000;
    return bad;
}
