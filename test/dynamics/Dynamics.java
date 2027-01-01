import java.io.File;import java.util.*;import org.openlca.sd.eqn.*;import org.openlca.sd.model.*;import org.openlca.sd.model.cells.*;
// Runs XMILE models with openLCA's own library (olca-sd). One line per variable: name, then all values of each time step.
public class Dynamics{
  static void put(StringBuilder s,Cell c){
    switch(c){
      case NumCell(double n)->s.append(' ').append(n);
      case TensorCell(Tensor t)->{for(int i=0;i<t.size();i++)put(s,t.get(i));}
      default->s.append(" -");
    }
  }
  public static void main(String[] a){
    for(var f:a){
      System.out.println("FILE "+f);
      var m=SdModel.readFrom(new File(f));if(m.isError()){System.out.println("ERROR "+m.error().replace('\n',' '));continue;}
      var sim=Simulator.of(m.value());if(sim.isError()){System.out.println("ERROR "+sim.error().replace('\n',' '));continue;}
      var by=new TreeMap<String,StringBuilder>();boolean bad=false;int n=0;
      for(var r:sim.value()){
        if(r.isError()){System.out.println("ERROR "+r.error().replace('\n',' '));bad=true;break;}n++;
        for(var v:r.value().vars().values()){var s=by.computeIfAbsent(v.name().value(),k->new StringBuilder());put(s,v.value());}
      }
      if(bad)continue;System.out.println("STEPS "+n);by.forEach((k,s)->System.out.println(k+"\t"+s.toString().trim()));
    }
  }
}
