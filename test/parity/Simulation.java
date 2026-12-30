import java.nio.file.*;import java.util.*;
import org.openlca.core.database.*;import org.openlca.core.math.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;import org.openlca.jsonld.*;import org.openlca.jsonld.input.*;
// Runs the Monte Carlo simulation of olca-core on the systems written by "systems.mjs <folder> <seed> mc" and compares mean, spread, 5% and 95% values.
public class Simulation{
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[0]);int runs=5000,n=0,bad=0;double worst=0;
    try(var db=Derby.createInMemory();var zip=ZipStore.open(dir.resolve("data.zip").toFile())){
      new JsonImport(zip,db).run();var drawn=new HashMap<String,Map<String,double[]>>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){
        var f=line.split("\t");
        var r=drawn.computeIfAbsent(f[0]+f[2],k->{
          var sys=db.get(ProductSystem.class,f[0]);
          var setup=CalculationSetup.of(sys).withImpactMethod(db.get(ImpactMethod.class,"m")).withAllocation(AllocationMethod.USE_DEFAULT).withRegionalization(f[2].equals("true")).withSimulationRuns(runs);
          if(!sys.parameterSets.isEmpty())setup.withParameters(sys.parameterSets.get(0).parameters);
          var sim=Simulator.create(setup,db).withSolver(new JavaSolver());var m=new HashMap<String,double[]>();
          int failed=0;
          for(int i=0;i<runs;i++){
            var x=sim.nextRun();if(x==null){i--;if(++failed>runs)throw new RuntimeException(k+": no run works");continue;}
            for(var v:x.getTotalImpacts())m.computeIfAbsent(v.impact().refId,y->new double[runs])[i]=v.value();
          }
          if(failed>0)System.out.println(k+": "+failed+" runs failed in openLCA");
          m.values().forEach(Arrays::sort);return m;}).get(f[4]);
        double mean=Arrays.stream(r).average().getAsDouble(),sd=Math.sqrt(Arrays.stream(r).map(x->(x-mean)*(x-mean)).sum()/(runs-1));
        double[] theirs={mean,sd,r[(int)Math.round(.05*(runs-1))],r[(int)Math.round(.95*(runs-1))]};
        for(int i=0;i<4;i++){
          // Two samples of 5,000 runs differ by chance: about 0.02 standard deviations for a mean, and more for the ends of a skewed spread.
          double x=Double.parseDouble(f[5+i]),d=Math.abs(x-theirs[i])/Math.max(1e-12,sd);n++;worst=Math.max(worst,d);
          if(d>(i<2?.15:.3)&&Math.abs(x-theirs[i])>1e-9){bad++;if(bad<20)System.out.println(f[0]+" "+f[2]+" "+f[4]+" "+List.of("mean","sd","5%","95%").get(i)+" openLCA="+theirs[i]+" ours="+x+" ("+d+" sd)");}
        }
      }
    }
    System.out.println("compared "+n+" statistics, "+bad+" differ, largest difference "+worst+" standard deviations");
    if(bad>0)System.exit(1);
  }
}
