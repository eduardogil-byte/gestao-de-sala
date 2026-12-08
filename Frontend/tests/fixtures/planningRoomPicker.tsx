import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { PlanningRoomPicker, type PlanningRoom } from "../../src/components/planning/PlanningRoomPicker";
import "../../src/index.css";

const rooms: PlanningRoom[] = [
  {id:3,name:"Sala ocupada",available:false,classification:"Compatible",reasons:["Conflito de sala"]},
  {id:2,name:"Sala com aviso",code:"LAB-02",location:"Bloco B",seats:25,available:true,
    classification:"Partial",technicalExceptionAvailable:true,reasons:["Faltam 5 computadores","Projetor não informado"]},
  {id:1,name:"Sala livre",code:"LAB-01",location:"Bloco A",seats:30,available:true,classification:"Compatible",reasons:[]},
];

function Fixture() {
  const [open,setOpen] = useState(true);
  const [selected,setSelected] = useState<number | null>(null);
  return <main className="p-4 text-ink">
    <button className="btn-secondary" onClick={()=>setOpen(true)}>Escolher sala</button>
    <p role="status">{selected ? `Sala ${selected} escolhida` : "Nenhuma sala escolhida"}</p>
    {open && <PlanningRoomPicker rooms={rooms} selected={selected} context="Aula prática · 10 encontros · 01/03 a 31/03"
      onClose={()=>setOpen(false)} onSelect={id=>{setSelected(id);setOpen(false);}} />}
  </main>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
(window as unknown as {adminTest: object}).adminTest = {};
