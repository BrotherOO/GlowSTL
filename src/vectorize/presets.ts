export interface SvgPreset {
  id: string;
  name: string;
  nameEn: string;
  emoji: string;
  svg: string;
}

export const SVG_PRESETS: SvgPreset[] = [
  {
    id: 'heart',
    name: 'Herz',
    nameEn: 'Heart',
    emoji: '❤️',
    svg: `<svg viewBox="0 0 200 185" xmlns="http://www.w3.org/2000/svg">
  <path d="M100 172 C86 160 16 112 16 62 C16 31 40 12 68 12 C84 12 95 20 100 32 C105 20 116 12 132 12 C160 12 184 31 184 62 C184 112 114 160 100 172 Z"/>
</svg>`,
  },
  {
    id: 'star',
    name: 'Stern',
    nameEn: 'Star',
    emoji: '⭐',
    svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <polygon points="100,12 126,68 188,76 142,118 154,180 100,149 46,180 58,118 12,76 74,68"/>
</svg>`,
  },
  {
    id: 'lightning',
    name: 'Blitz',
    nameEn: 'Lightning',
    emoji: '⚡',
    svg: `<svg viewBox="0 0 180 220" xmlns="http://www.w3.org/2000/svg">
  <polygon points="108,10 24,118 82,118 58,210 156,96 98,96"/>
</svg>`,
  },
  {
    id: 'crown',
    name: 'Krone',
    nameEn: 'Crown',
    emoji: '👑',
    svg: `<svg viewBox="0 0 220 165" xmlns="http://www.w3.org/2000/svg">
  <polygon points="24,145 12,46 66,88 110,20 154,88 208,46 196,145"/>
</svg>`,
  },
  {
    id: 'moon',
    name: 'Halbmond',
    nameEn: 'Crescent Moon',
    emoji: '🌙',
    svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <polygon points="96.0,18.9 98.7,20.5 100.4,23.2 100.7,26.3 99.6,29.3 88.4,40.3 82.2,49.1 77.7,59.0 74.9,69.4 74.0,80.2 75.0,90.9 77.8,101.4 82.4,111.1 88.6,120.0 96.3,127.6 105.1,133.8 115.0,138.3 125.4,141.1 136.2,142.0 146.9,141.0 163.6,136.4 166.6,137.3 168.9,139.4 170.1,142.4 169.8,145.5 164.6,152.9 154.5,163.0 142.7,171.2 129.8,177.1 115.9,180.8 101.7,182.0 87.5,180.7 73.7,176.9 60.7,170.8 49.1,162.6 39.0,152.5 30.8,140.7 24.9,127.8 21.2,113.9 20.0,99.7 21.3,85.5 25.1,71.7 31.2,58.7 39.4,47.1 49.5,37.0 61.3,28.8 74.2,22.9 88.1,19.2 92.8,18.6"/>
</svg>`,
  },
  {
    id: 'cloud',
    name: 'Wolke',
    nameEn: 'Cloud',
    emoji: '☁️',
    svg: `<svg viewBox="0 0 225 155" xmlns="http://www.w3.org/2000/svg">
  <path d="M48 136 L178 136 C200 136 212 121 212 102 C212 84 199 70 181 68 C177 38 151 18 120 18 C95 18 74 32 65 54 C40 54 20 73 20 97 C20 120 33 136 48 136 Z"/>
</svg>`,
  },
  {
    id: 'sun',
    name: 'Sonne',
    nameEn: 'Sun',
    emoji: '☀️',
    svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <polygon points="190,100 157.3,123.7 163.6,163.6 123.7,157.3 100,190 76.3,157.3 36.4,163.6 42.7,123.7 10,100 42.7,76.3 36.4,36.4 76.3,42.7 100,10 123.7,42.7 163.6,36.4 157.3,76.3"/>
</svg>`,
  },
  {
    id: 'paw',
    name: 'Pfote',
    nameEn: 'Paw',
    emoji: '🐾',
    svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <ellipse cx="42" cy="72" rx="18" ry="25" transform="rotate(-18 42 72)"/>
  <ellipse cx="80" cy="45" rx="17" ry="25" transform="rotate(-6 80 45)"/>
  <ellipse cx="122" cy="45" rx="17" ry="25" transform="rotate(6 122 45)"/>
  <ellipse cx="158" cy="72" rx="18" ry="25" transform="rotate(18 158 72)"/>
  <path d="M100 84 C70 84 48 112 48 138 C48 158 66 170 82 164 C92 160 108 160 118 164 C134 170 152 158 152 138 C152 112 130 84 100 84 Z"/>
</svg>`,
  },
  {
    id: 'cat',
    name: 'Katze',
    nameEn: 'Cat',
    emoji: '🐱',
    svg: `<svg viewBox="0 0 200 185" xmlns="http://www.w3.org/2000/svg">
  <path d="M100 52 L126 52 L164 16 L172 78 C184 98 182 128 164 148 C148 166 125 174 100 174 C75 174 52 166 36 148 C18 128 16 98 28 78 L36 16 L74 52 Z"/>
</svg>`,
  },
  {
    id: 'dino',
    name: 'Dino',
    nameEn: 'Dino',
    emoji: '🦖',
    svg: `<svg viewBox="0 0 215 200" xmlns="http://www.w3.org/2000/svg">
  <path d="M164 22 C188 22 202 35 202 52 C202 68 188 78 166 78 L156 78 L152 120 C150 144 142 164 134 184 L104 184 L104 156 L78 156 L78 184 L48 184 L48 150 C26 148 12 136 12 122 C12 112 20 108 30 110 C44 112 58 104 70 94 C86 80 106 78 122 84 L126 46 C128 31 143 22 164 22 Z"/>
</svg>`,
  },
  {
    id: 'butterfly',
    name: 'Schmetterling',
    nameEn: 'Butterfly',
    emoji: '🦋',
    svg: `<svg viewBox="0 0 200 185" xmlns="http://www.w3.org/2000/svg">
  <path d="M100 44 C118 16 162 10 180 34 C196 56 182 88 148 98 C176 108 182 142 160 162 C140 178 112 166 100 138 C88 166 60 178 40 162 C18 142 24 108 52 98 C18 88 4 56 20 34 C38 10 82 16 100 44 Z"/>
</svg>`,
  },
  {
    id: 'flower',
    name: 'Blume',
    nameEn: 'Flower',
    emoji: '🌸',
    svg: `<svg viewBox="0 0 200 202" xmlns="http://www.w3.org/2000/svg">
  <path d="M73.5 63.6 C60.1 10.5 139.9 10.5 126.5 63.6 C172.8 34.4 197.5 110.2 142.8 113.9 C184.9 149.0 120.4 195.9 100.0 145.0 C79.6 195.9 15.1 149.0 57.2 113.9 C2.5 110.2 27.2 34.4 73.5 63.6 Z"/>
</svg>`,
  },
  {
    id: 'clover',
    name: 'Kleeblatt',
    nameEn: 'Clover',
    emoji: '🍀',
    svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
  <path d="M100 62 C102 18 148 12 170 30 C188 52 182 98 138 100 C182 102 188 148 170 170 C148 188 102 182 100 138 C98 182 52 188 30 170 C12 148 18 102 62 100 C18 98 12 52 30 30 C52 12 98 18 100 62 Z"/>
</svg>`,
  },
  {
    id: 'gamepad',
    name: 'Controller',
    nameEn: 'Controller',
    emoji: '🎮',
    svg: `<svg viewBox="0 0 220 165" xmlns="http://www.w3.org/2000/svg">
  <path d="M72 32 L148 32 C176 32 196 52 202 82 L208 116 C211 134 198 148 182 148 C168 148 158 138 150 122 L140 104 L80 104 L70 122 C62 138 52 148 38 148 C22 148 9 134 12 116 L18 82 C24 52 44 32 72 32 Z"/>
</svg>`,
  },
  {
    id: 'rocket',
    name: 'Rakete',
    nameEn: 'Rocket',
    emoji: '🚀',
    svg: `<svg viewBox="0 0 200 212" xmlns="http://www.w3.org/2000/svg">
  <path d="M100 12 C128 42 140 82 140 126 L172 158 L172 192 L136 176 L124 198 L76 198 L64 176 L28 192 L28 158 L60 126 C60 82 72 42 100 12 Z"/>
</svg>`,
  },
  {
    id: 'music',
    name: 'Musiknote',
    nameEn: 'Music Note',
    emoji: '🎵',
    svg: `<svg viewBox="0 0 190 198" xmlns="http://www.w3.org/2000/svg">
  <path d="M62 24 L176 14 L176 140 C176 160 158 176 136 176 C114 176 100 162 100 144 C100 126 116 112 138 112 C143 112 147 113 150 114 L150 48 L88 54 L88 150 C88 170 70 186 48 186 C26 186 12 172 12 154 C12 136 28 122 50 122 C55 122 59 123 62 124 Z"/>
</svg>`,
  },
  {
    id: 'ghost',
    name: 'Geist',
    nameEn: 'Ghost',
    emoji: '👻',
    svg: `<svg viewBox="0 0 190 210" xmlns="http://www.w3.org/2000/svg">
  <path d="M95 16 C50 16 22 50 22 96 L22 184 C22 192 32 196 39 190 L58 172 L77 190 C87 199 103 199 113 190 L132 172 L151 190 C158 196 168 192 168 184 L168 96 C168 50 140 16 95 16 Z"/>
</svg>`,
  },
  {
    id: 'flame',
    name: 'Flamme',
    nameEn: 'Flame',
    emoji: '🔥',
    svg: `<svg viewBox="0 0 180 210" xmlns="http://www.w3.org/2000/svg">
  <path d="M96 12 C122 44 158 82 158 130 C158 172 126 198 90 198 C52 198 22 170 22 130 C22 102 38 78 54 62 C52 80 60 92 72 94 C66 64 76 34 96 12 Z"/>
</svg>`,
  },
  {
    id: 'diamond',
    name: 'Diamant',
    nameEn: 'Diamond',
    emoji: '💎',
    svg: `<svg viewBox="0 0 200 185" xmlns="http://www.w3.org/2000/svg">
  <polygon points="52,18 148,18 188,68 100,172 12,68"/>
</svg>`,
  },
  {
    id: 'trophy',
    name: 'Pokal',
    nameEn: 'Trophy',
    emoji: '🏆',
    svg: `<svg viewBox="0 0 200 210" xmlns="http://www.w3.org/2000/svg">
  <path d="M44 20 L156 20 L156 38 L184 38 C192 38 196 44 196 54 C196 82 178 104 150 110 C142 128 130 140 118 146 L118 166 L154 166 L160 192 L40 192 L46 166 L82 166 L82 146 C70 140 58 128 50 110 C22 104 4 82 4 54 C4 44 8 38 16 38 L44 38 Z"/>
</svg>`,
  },
];
