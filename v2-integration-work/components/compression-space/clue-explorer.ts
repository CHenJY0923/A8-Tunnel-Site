import type {Case} from './model-tuned';
import {CLUE_WORDS} from './fifth-clue';

export const CLUE_RULER_STEP=160;
export function centeredClueIndex(scrollLeft:number,viewportWidth:number,count:number=CLUE_WORDS.length){
 const gutter=Math.max(24,(viewportWidth-CLUE_RULER_STEP)/2);
 const center=scrollLeft+viewportWidth/2;
 return Math.max(0,Math.min(count-1,Math.round((center-gutter-CLUE_RULER_STEP/2)/CLUE_RULER_STEP)));
}

export const CLUE_BRANCHES=[
 {id:'E1',label:'入口'}, {id:'MM',label:'毫米 · 材料'}, {id:'M',label:'米 · 身体'},
 {id:'KM',label:'千米 · 城市'}, {id:'LY',label:'光年 · 概念'}, {id:'E2',label:'出口'},
] as const;

// The index searches the complete archive by its original tags across scales.
export function clueExplorerCases(entries: Case[], keyword: string) {
 if (!(CLUE_WORDS as readonly string[]).includes(keyword)) return [];
 return entries.filter(entry => entry.tags.includes(keyword))
  .sort((a,b) => a.id.localeCompare(b.id, undefined, {numeric:true}));
}

export function clueExplorerBranches(cases: Case[]) {
 return CLUE_BRANCHES.map(branch => ({...branch, cases: cases.filter(entry => entry.category === branch.id)}))
  .filter(branch => branch.cases.length > 0);
}
