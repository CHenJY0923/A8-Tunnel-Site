import {Color} from 'three';
import type {CLUE_WORDS} from './fifth-clue';

type Keyword=typeof CLUE_WORDS[number];
type Segment=readonly [end:number,from:string,to:string];

// Fixed main colors follow the supplied Reality/Concept and Humanities/Technology chart.
export const CLUE_MAIN_COLORS={
  "生存": "#f5ba43",
  "劳动": "#f98a49",
  "阈限": "#ed72a2",
  "异化": "#b76ee0",
  "交往": "#b9cd59",
  "感知": "#dfb57d",
  "记忆": "#dca0bd",
  "想象": "#ad8be8",
  "构造": "#67c797",
  "掘进": "#63c7c0",
  "遮蔽": "#9aa9e8",
  "跳转": "#9681e4",
  "输运": "#29b99e",
  "联通": "#35bfd2",
  "循环": "#649be7",
  "折叠": "#8374da"
} satisfies Record<Keyword,string>;

// Each lane has its own uneven intervals. Colors interpolate inside an interval
// and restart at the next boundary. Transport follows the jade/mint/lilac reference.
export const CLUE_SEGMENTS={
  "生存": [
    [
      0.28,
      "#f5ba43",
      "#ffde84"
    ],
    [
      0.35,
      "#271c0d",
      "#826022"
    ],
    [
      0.49,
      "#f5ba43",
      "#eb923a"
    ],
    [
      0.57,
      "#bd9fea",
      "#ecd8fa"
    ],
    [
      0.86,
      "#f5ce65",
      "#b98825"
    ],
    [
      1,
      "#e9f4cb",
      "#d5b654"
    ]
  ],
  "劳动": [
    [
      0.14,
      "#ffad72",
      "#ef6d32"
    ],
    [
      0.42,
      "#f98a49",
      "#ffd1a0"
    ],
    [
      0.51,
      "#202822",
      "#648d7e"
    ],
    [
      0.74,
      "#f98a49",
      "#d15629"
    ],
    [
      0.79,
      "#c0e9cf",
      "#96d9cd"
    ],
    [
      1,
      "#f98a49",
      "#ffe2ab"
    ]
  ],
  "阈限": [
    [
      0.21,
      "#ef8bb6",
      "#da538b"
    ],
    [
      0.29,
      "#23232f",
      "#73668c"
    ],
    [
      0.6,
      "#ed72a2",
      "#ffd6dc"
    ],
    [
      0.67,
      "#a7e2cf",
      "#68bcb5"
    ],
    [
      0.83,
      "#ed72a2",
      "#bb4879"
    ],
    [
      1,
      "#e6b5d8",
      "#f489b7"
    ]
  ],
  "异化": [
    [
      0.33,
      "#c28ae8",
      "#a84dd0"
    ],
    [
      0.4,
      "#1f2334",
      "#414887"
    ],
    [
      0.55,
      "#c58be9",
      "#e0b5fa"
    ],
    [
      0.61,
      "#ffe2a2",
      "#d5b56c"
    ],
    [
      0.92,
      "#b76ee0",
      "#8352b2"
    ],
    [
      1,
      "#95d8cf",
      "#b1a2de"
    ]
  ],
  "交往": [
    [
      0.17,
      "#c5dc77",
      "#9db63d"
    ],
    [
      0.38,
      "#c2ce69",
      "#e8f0ac"
    ],
    [
      0.47,
      "#293427",
      "#63764a"
    ],
    [
      0.58,
      "#d8b2e9",
      "#b28bcf"
    ],
    [
      0.84,
      "#b9cd59",
      "#e0e8a0"
    ],
    [
      1,
      "#80b58a",
      "#c1d178"
    ]
  ],
  "感知": [
    [
      0.25,
      "#eacb97",
      "#d5a15f"
    ],
    [
      0.31,
      "#29251d",
      "#765b37"
    ],
    [
      0.5,
      "#dfb57d",
      "#f5e2bb"
    ],
    [
      0.59,
      "#8ec9d1",
      "#79a6c7"
    ],
    [
      0.78,
      "#e5bd8c",
      "#ad793f"
    ],
    [
      1,
      "#f1d9ad",
      "#d6ac74"
    ]
  ],
  "记忆": [
    [
      0.11,
      "#e5b8d1",
      "#c783ab"
    ],
    [
      0.37,
      "#dca0bd",
      "#f6d8e7"
    ],
    [
      0.45,
      "#242e31",
      "#496566"
    ],
    [
      0.69,
      "#dda7c7",
      "#ad6594"
    ],
    [
      0.75,
      "#eada9e",
      "#f6e3b9"
    ],
    [
      1,
      "#dca0bd",
      "#e9c3d6"
    ]
  ],
  "想象": [
    [
      0.3,
      "#bea0ed",
      "#9271ca"
    ],
    [
      0.39,
      "#272133",
      "#5a4281"
    ],
    [
      0.46,
      "#9bddd1",
      "#d4f3e5"
    ],
    [
      0.71,
      "#ad8be8",
      "#e3d0fb"
    ],
    [
      0.77,
      "#f3b39e",
      "#dd8c98"
    ],
    [
      1,
      "#a783df",
      "#7657ad"
    ]
  ],
  "构造": [
    [
      0.22,
      "#84deac",
      "#48b080"
    ],
    [
      0.3,
      "#182c25",
      "#417d5f"
    ],
    [
      0.57,
      "#67c797",
      "#b0f0c9"
    ],
    [
      0.64,
      "#b8a0e5",
      "#d5b5ef"
    ],
    [
      0.81,
      "#67c797",
      "#3e936c"
    ],
    [
      1,
      "#d7e8b5",
      "#8dd4a6"
    ]
  ],
  "掘进": [
    [
      0.13,
      "#9ce7dc",
      "#58b9b4"
    ],
    [
      0.34,
      "#63c7c0",
      "#3fa59d"
    ],
    [
      0.43,
      "#152e2e",
      "#347b73"
    ],
    [
      0.68,
      "#9fe3d5",
      "#cbf0df"
    ],
    [
      0.74,
      "#c3a0ed",
      "#d6b9ef"
    ],
    [
      0.9,
      "#63c7c0",
      "#399789"
    ],
    [
      1,
      "#ebdfae",
      "#8cd4ca"
    ]
  ],
  "遮蔽": [
    [
      0.35,
      "#afbbf3",
      "#7d91d5"
    ],
    [
      0.42,
      "#1c2438",
      "#4a5279"
    ],
    [
      0.54,
      "#9aa9e8",
      "#d4defd"
    ],
    [
      0.63,
      "#f0b68b",
      "#ddb490"
    ],
    [
      0.85,
      "#9aa9e8",
      "#6c7bb5"
    ],
    [
      1,
      "#93d8cc",
      "#bac5ec"
    ]
  ],
  "跳转": [
    [
      0.18,
      "#b49af2",
      "#8068d0"
    ],
    [
      0.26,
      "#27213d",
      "#54458d"
    ],
    [
      0.53,
      "#9681e4",
      "#dbcefb"
    ],
    [
      0.59,
      "#d6e9a4",
      "#e8efc8"
    ],
    [
      0.77,
      "#9681e4",
      "#624da8"
    ],
    [
      0.84,
      "#ef9fc9",
      "#ce7eb3"
    ],
    [
      1,
      "#ae9be9",
      "#8c72c9"
    ]
  ],
  "输运": [
    [
      0.19,
      "#218f83",
      "#57c8b4"
    ],
    [
      0.29,
      "#7fd9c6",
      "#cab0ec"
    ],
    [
      0.36,
      "#bb9be5",
      "#80d9c7"
    ],
    [
      0.46,
      "#152d29",
      "#209982"
    ],
    [
      0.64,
      "#2db99d",
      "#8ce1cb"
    ],
    [
      0.72,
      "#dcf2e6",
      "#acdfd4"
    ],
    [
      0.83,
      "#16302a",
      "#42b79e"
    ],
    [
      1,
      "#2bb99e",
      "#9bdac8"
    ]
  ],
  "联通": [
    [
      0.24,
      "#60d8e5",
      "#26a7bc"
    ],
    [
      0.32,
      "#132e36",
      "#316d80"
    ],
    [
      0.47,
      "#35bfd2",
      "#a9edf1"
    ],
    [
      0.55,
      "#e3c096",
      "#eed6af"
    ],
    [
      0.82,
      "#35bfd2",
      "#208da7"
    ],
    [
      0.9,
      "#bb9ee6",
      "#a4b6ef"
    ],
    [
      1,
      "#55cbd7",
      "#a1e7e6"
    ]
  ],
  "循环": [
    [
      0.12,
      "#8db9f1",
      "#4f87d1"
    ],
    [
      0.4,
      "#649be7",
      "#bfd9fa"
    ],
    [
      0.49,
      "#16283d",
      "#3d5e8a"
    ],
    [
      0.61,
      "#a5dfb9",
      "#d2edd3"
    ],
    [
      0.88,
      "#649be7",
      "#3a72bc"
    ],
    [
      1,
      "#ceb2e9",
      "#8dacec"
    ]
  ],
  "折叠": [
    [
      0.26,
      "#a69ae9",
      "#7765c6"
    ],
    [
      0.34,
      "#25213c",
      "#4d4187"
    ],
    [
      0.63,
      "#8374da",
      "#c4b9f4"
    ],
    [
      0.7,
      "#f1be99",
      "#e1a17e"
    ],
    [
      0.85,
      "#8374da",
      "#5646a1"
    ],
    [
      0.91,
      "#9be1d0",
      "#bcded7"
    ],
    [
      1,
      "#a491e5",
      "#7461c0"
    ]
  ]
} satisfies Record<Keyword,readonly Segment[]>;

export const clueTints=new Map(Object.entries(CLUE_MAIN_COLORS).map(([word,color])=>[word,new Color(color)]));
export const clueColorWords=Object.keys(CLUE_MAIN_COLORS);

const vec=(hex:string)=>{
 const {r,g,b}=new Color(hex);
 return 'vec3('+[r,g,b].map(c=>c.toFixed(5)).join(',')+')';
};

export const clueInkShader=`
uniform float uClueLaneIds[16];
vec4 clueInk(vec3 base,vec2 uv,float depth,float tunnel){
 vec3 ink=base;
 ${clueColorWords.map((word,index)=>{
  let start=0;
  const segments=CLUE_SEGMENTS[word as Keyword];
  const branches=segments.map(([end,from,to],i)=>{
   const phase='smoothstep('+start.toFixed(4)+','+end.toFixed(4)+',depth)';
   const code=(i?'else ':'')+'if(depth<='+end.toFixed(4)+'){ink=mix('+vec(from)+','+vec(to)+','+phase+');}';
   start=end;
   return code;
  }).join('\n');
  return (index?'else ':'')+'if(abs(tunnel-uClueLaneIds['+index+'])<.1){'+branches+'}';
 }).join('\n')}
 // Every rectangle samples one depth band, so section boundaries remain crisp
 // across all four edges. This small pigment grain has no animation or glow.
 float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 return vec4(ink*(1.0+grain*.045),1.18);
}
`;
