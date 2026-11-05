"use client";
import type {InputHTMLAttributes} from "react";
import {formatarMoedaBR,valorMonetarioDaDigitacao} from "@/lib/money-input";
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,"type"|"value"|"onChange"> & {
 value:string|number|null|undefined;
 onValueChange?:(valor:string)=>void;
};
export default function MoneyInput({value,onValueChange,...props}:Props){
 return <input {...props} type="text" inputMode="numeric" placeholder={props.placeholder||"R$ 0,00"}
  value={formatarMoedaBR(value)}
  onChange={e=>onValueChange?.(valorMonetarioDaDigitacao(e.target.value))}/>;
}
