import java.io.File;import org.openlca.core.database.Derby;import org.openlca.core.math.SystemCalculator;import org.openlca.sd.interop.*;import org.openlca.sd.model.SdModel;
// Runs every system dynamics model of an unpacked openLCA database with openLCA's own library and prints the impacts and costs of each time step.
public class Coupled{
  public static void main(String[] a)throws Exception{
    var folder=new File(a[0]);
    try(var db=new Derby(folder)){
      for(var dir:new File(folder,"_olca_/sd-models").listFiles())for(var f:dir.listFiles()){
        var m=SdModel.readFrom(f).value();System.out.println("MODEL "+m.id()+"\t"+f.getName()+"\t"+m.positions().size());
        var sim=CoupledSimulator.of(m,db,new SystemCalculator(db)).value();sim.run(new Progress(){public void tick(){}public boolean isCanceled(){return false;}});
        var res=sim.getResult();if(res.isError()){System.out.println("ERROR "+res.error());continue;}var r=res.value();
        for(var i:r.getImpactCategories())System.out.println(i.refId+"\t"+java.util.Arrays.toString(r.impactResultsOf(i)));
        System.out.println("costs\t"+java.util.Arrays.toString(r.costResults()));
      }
    }
    System.exit(0);
  }
}
