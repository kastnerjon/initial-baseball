export type ScoreBars = Readonly<{
  total:number;
  bars:readonly {points:number;count:number;selected:boolean}[];
}>;

/** points-v4 uses half-point indexes. Never guess a missing distribution. */
export function scoreBars(histogram:unknown,total:number,own?:number):ScoreBars|null {
  if(!Number.isSafeInteger(total)||total<=0||!Array.isArray(histogram)||histogram.length!==9)return null;
  if(!Array.from(histogram).every(n=>Number.isSafeInteger(n)&&n>=0)
    ||histogram[3]!==0||histogram[5]!==0||histogram[7]!==0
    ||histogram.reduce((sum,n)=>sum+n,0)!==total)return null;
  const bars=[4,3,2,1,0.5,0].map(points=>({
    points,count:histogram[points*2] as number,selected:points===own,
  }));
  return {total,bars};
}
