import java.nio.file.*;import java.util.*;import java.util.zip.ZipFile;
import org.openlca.core.database.*;import org.openlca.core.database.upgrades.Upgrades;import org.openlca.core.math.*;import org.openlca.core.matrix.format.*;import org.openlca.core.matrix.solvers.*;import org.openlca.core.model.*;
import org.openlca.nativelib.*;
// Calculates the processes of ours.tsv (see database.mjs) with olca-core on a .zolca file. The backup is unpacked into the folder, and the original is only read.
// The sparse solver is the one openLCA uses. It is fetched from Maven Central on the first run.
public class Database{
  // UMFPACK can run out of memory on networks that fill up, and then returns zeros without a word. So every solution is put back into
  // openLCA's own matrix. Only if it does not fit, the same matrix is solved by Gauss-Seidel instead.
  static class Checked extends NativeSolver{
    @Override public Factorization factorize(MatrixReader m){
      if(!(m instanceof HashPointMatrix||m instanceof CscMatrix))return super.factorize(m);
      var c=CscMatrix.of(m);var inner=hasSparseSupport()?super.factorize(c):null;int n=c.rows,size=c.values.length;
      var start=new int[n+1];for(int k=0;k<size;k++)start[c.rowIndices[k]+1]++;for(int i=0;i<n;i++)start[i+1]+=start[i];
      var at=start.clone();var column=new int[size];var value=new double[size];
      for(int j=0;j<n;j++)for(int k=c.columnPointers[j];k<c.columnPointers[j+1];k++){int p=at[c.rowIndices[k]]++;column[p]=j;value[p]=c.values[k];}
      return new Factorization(){
        boolean gone;
        double error(double[] x,double[] b){double worst=0;for(int i=0;i<n;i++){double s=-b[i],all=Math.abs(b[i]);for(int k=start[i];k<start[i+1];k++){double v=value[k]*x[column[k]];s+=v;all+=Math.abs(v);}if(!(all==0||Math.abs(s)/all<=worst))worst=Math.abs(s)/all;}return worst;}
        public int size(){return n;}public boolean isDisposed(){return gone;}public void dispose(){if(!gone&&inner!=null)inner.dispose();gone=true;}
        public double[] solve(double[] b){
          if(inner!=null){var x=inner.solve(b);double s=0,most=0;for(int i=0;i<n;i++){double d=-b[i];for(int k=start[i];k<start[i+1];k++)d+=value[k]*x[column[k]];s=Math.max(s,Math.abs(d));most=Math.max(most,Math.abs(b[i]));}
            System.out.printf(Locale.ROOT,"UMFPACK: residual %.1e%n",s/most);if(s/most<1e-6)return x;}
          var x=new double[n];int turn=0;
          for(;turn<5000;turn++){
            for(int i=0;i<n;i++){double s=b[i],own=0;for(int k=start[i];k<start[i+1];k++)if(column[k]==i)own+=value[k];else s-=value[k]*x[column[k]];x[i]=s/own;}
            if(turn%5==4&&error(x,b)<1e-13)break;
          }
          double e=error(x,b);System.out.printf(Locale.ROOT,"Gauss-Seidel: %d turns, error %.1e%n",turn+1,e);if(!(e<1e-10))throw new RuntimeException("openLCA's matrix has no solution");return x;
        }
      };
    }
  }
  public static void main(String[] a)throws Exception{
    var dir=Path.of(a[1]);var data=dir.resolve("openlca");var lib=dir.resolve("native").toFile();
    if(!NativeLib.isLibraryDir(lib))lib.mkdirs();
    NativeLib.loadFrom(lib);
    if(!NativeLib.isLoaded(org.openlca.nativelib.Module.UMFPACK)){LibDownload.fetch(LibDownload.Repo.MAVEN,org.openlca.nativelib.Module.UMFPACK,lib);NativeLib.reloadFrom(lib);}
    System.out.println("sparse solver: "+NativeLib.isLoaded(org.openlca.nativelib.Module.UMFPACK));
    if(!Files.exists(data)){
      Files.createDirectories(data);
      try(var zip=new ZipFile(a[0])){for(var e:Collections.list(zip.entries())){
        var to=data.resolve(e.getName().replace('\\','/')).normalize();if(!to.startsWith(data))throw new Exception("Unsafe path in the backup");
        if(e.isDirectory()){Files.createDirectories(to);continue;}if(e.getName().endsWith(".lck"))continue;
        Files.createDirectories(to.getParent());try(var in=zip.getInputStream(e)){Files.copy(in,to);}
      }}
    }
    Path folder;try(var s=Files.walk(data)){folder=s.filter(Files::isDirectory).filter(d->Derby.isDerbyFolder(d.toFile())).findFirst().orElseThrow();}
    try(var db=new Derby(folder.toFile())){
      if(db.getVersion()<IDatabase.CURRENT_VERSION)Upgrades.on(db);
      // The allocation and the use of places chosen in the first step.
      var set=Files.exists(dir.resolve("settings.txt"))?Files.readString(dir.resolve("settings.txt")).trim().split(" "):new String[]{"DEFAULT","false"};
      var allocation=switch(set[0]){case "NONE"->AllocationMethod.NONE;case "PHYSICAL"->AllocationMethod.PHYSICAL;case "ECONOMIC"->AllocationMethod.ECONOMIC;case "CAUSAL"->AllocationMethod.CAUSAL;default->AllocationMethod.USE_DEFAULT;};
      var runs=new LinkedHashMap<String,LinkedHashSet<String>>();
      for(var line:Files.readAllLines(dir.resolve("ours.tsv"))){var f=line.split("\t");var m=runs.computeIfAbsent(f[0],k->new LinkedHashSet<>());if(f[1].equals("impact"))m.add(f[2]);}
      var out=new ArrayList<String>();var calc=new SystemCalculator(db).withSolver(new Checked());
      for(var run:runs.entrySet()){
        var p=db.get(org.openlca.core.model.Process.class,run.getKey());boolean first=true;
        for(var id:run.getValue()){
          long t=System.nanoTime();
          var r=calc.calculate(CalculationSetup.of(p).withImpactMethod(db.get(ImpactMethod.class,id)).withAllocation(allocation).withRegionalization(set[1].equals("true")));
          for(var v:r.getTotalImpacts())out.add(run.getKey()+"\timpact\t"+id+"\t"+v.impact().refId+"\t"+v.value());
          if(first&&r.enviIndex()!=null){
            var sum=new TreeMap<String,Double>();for(var v:r.getTotalFlows())sum.merge(v.enviFlow().flow().refId,v.value(),Double::sum);
            sum.forEach((f,v)->out.add(run.getKey()+"\tflow\t-\t"+f+"\t"+v));
          }
          System.out.println(r.techIndex().size()+" processes, "+(System.nanoTime()-t)/1000000+" ms");r.dispose();first=false;
        }
      }
      Files.write(dir.resolve("theirs.tsv"),out);System.out.println(out.size()+" values");
    }
  }
}
