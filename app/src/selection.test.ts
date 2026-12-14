import {describe,expect,it} from 'vitest';
import {contextSelection,selectItems} from './selection';

describe('editor multi-selection',()=>{
  it('supports Ctrl and Command toggle without losing the rest of the selection',()=>{
    expect(selectItems([0,1,2,3],[0],2,0,{ctrlKey:true})).toEqual([0,2]);
    expect(selectItems([0,1,2,3],[0,2],0,2,{metaKey:true})).toEqual([2]);
    expect(selectItems(['a','b','c'],['b'],'b','b',{ctrlKey:true})).toEqual([]);
  });
  it('selects forward and backward Shift ranges in visible ordering',()=>{
    expect(selectItems(['a','b','c','d'],['b'],'d','b',{shiftKey:true})).toEqual(['b','c','d']);
    expect(selectItems([0,1,2,3],[3],1,3,{shiftKey:true})).toEqual([1,2,3]);
    expect(selectItems([0,1,2,3,4],[0],4,2,{shiftKey:true,ctrlKey:true})).toEqual([0,2,3,4]);
  });
  it('keeps a selected group on right-click but selects a new target alone',()=>{
    expect(contextSelection([0,2,3],2)).toEqual([0,2,3]);
    expect(contextSelection([0,2,3],1)).toEqual([1]);
  });
});
