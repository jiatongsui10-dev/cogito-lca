import java.io.File;import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.*;import org.openlca.core.matrix.linking.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Runs GreenDelta's own olca-core on the same data and compares every total.
public class Parity{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();
      var method=db.get(ImpactMethod.class,"demo-indicators");
      double worst=0;int n=0,bad=0;var systems=new HashMap<String,ProductSystem>();var results=new HashMap<String,org.openlca.core.results.LcaResult>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){
        var f=line.split("\t");
        var sys=systems.computeIfAbsent(f[0],id->new ProductSystemBuilder(db,new LinkingConfig().providerLinking(ProviderLinking.PREFER_DEFAULTS)).build(db.get(org.openlca.core.model.Process.class,id)));
        var key=f[0]+f[1];
        var r=results.computeIfAbsent(key,k->{
          var p=sys.referenceProcess;var e=p.quantitativeReference;
          var setup=CalculationSetup.of(sys).withAmount(e.amount).withUnit(e.unit).withFlowPropertyFactor(e.flowPropertyFactor).withImpactMethod(method)
            .withAllocation(f[1].equals("DEFAULT")?AllocationMethod.USE_DEFAULT:AllocationMethod.PHYSICAL);
          return new SystemCalculator(db).withSolver(new JavaSolver()).calculate(setup);});
        for(var v:r.getTotalImpacts())if(v.impact().refId.equals(f[2])){
          double x=Double.parseDouble(f[4]),d=Math.abs(v.value()-x)/Math.max(1e-12,Math.abs(v.value()));n++;worst=Math.max(worst,d);
          if(d>1e-8){bad++;if(bad<9)System.out.println(sys.name+" "+f[1]+" "+f[2]+" openLCA="+v.value()+" ours="+x+" size="+f[5]+"/"+r.techIndex().size());}
        }
      }
      System.out.println("compared "+n+" totals, "+bad+" differ, largest relative difference "+worst);
    }
  }
}
