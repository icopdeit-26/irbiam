// Invented demonstration parameters, NOT bank policy or source workbook data.
export const model={version:'synthetic-example',inherent:[20,10,10,10,10,10,10,10,10],control:[20,10,10,10,10,10,10,10,10],priority:[50,10,10,10,10,10],cefCap:.6,timeWindowMonths:24,priorityThresholds:[60,40,20],residualThresholds:[60,40,20],mandatoryMinimum:3};
export const input={inherent:Array(9).fill(4),control:Array(9).fill(3),priority:[50,12,50,50,50],mandatory:false,material:false};
export const severityPolicy={potentialWeightBps:4000,financial:[10000n,5000n,1000n],customers:[500,50,5],disruptionMinutes:[300,120,30]};
