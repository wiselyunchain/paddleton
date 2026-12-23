// The game registry. The home screen is built from this list (GET /api/games), so adding a game means adding an entry here,
// a board in _lib.js BOARD, the game's client code and one view. No home-screen code changes.
// logo: path to the game's square logo (shown on the home screen). icon: fallback pixel picture used when there is no logo. a = main colour, d = second colour, w = white, . = empty.
module.exports = [
  { id: 'dig', title: 'Dig Breaker', logo: '/assets/logo-dig.svg', logo: 'games/dig/logo.png', tagline: 'Carve craters, catch power-ups.', featured: true,
    description: 'A brick breaker where your ball digs through the terrain. Clear 50 levels across 10 worlds, collect power-ups and earn up to three stars per level.',
    meta: '50 levels · 10 worlds', art: { from: '#B8F36B', to: '#8B7CFF', icon: ['aaa.aaa.aaa.', 'aaa.aaa.aaa.', '............', '.....ww.....', '.....ww.....', '............', '............', '............', '...dddddd...', '...dddddd...'] } },
  { id: 'snake', title: 'Snake', logo: '/assets/logo-snake.svg', logo: 'games/snake/logo.png', tagline: 'The Nokia classic, with gates.',
    description: 'Guide the snake, eat to grow and slip through wrap-around gates. 20 levels across 4 worlds, with Easy, Normal and Hard speeds.',
    meta: '20 levels · 4 worlds', art: { from: '#FFB45E', to: '#B8F36B', icon: ['............', '..aaaaaaaa..', '..a.........', '..a.........', '..aaaaaaaa..', '.........a..', '.........a.w', '..dddddddd..'] } },
];
