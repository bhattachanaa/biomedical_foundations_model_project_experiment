import pandas as pd
import numpy as np
import json
from sklearn.decomposition import IncrementalPCA
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import cross_val_score
import umap as umap_lib

print("Step 1: Loading metadata...")
meta = pd.read_csv("meta.csv")
meta = meta.set_index("Sample")
print("Metadata: " + str(len(meta)) + " samples")

print("Step 2: Loading and transposing gen.csv (genes=rows, samples=cols)...")
gen_raw = pd.read_csv("gen.csv", index_col=0)
print("  Raw shape: " + str(gen_raw.shape) + " (genes x samples)")
gen = gen_raw.T
print("  Transposed shape: " + str(gen.shape) + " (samples x genes)")
sample_order = gen.index.tolist()
X = gen.values.astype(np.float32)
del gen_raw, gen
print("  Genes: " + str(X.shape[1]) + ", Samples: " + str(X.shape[0]))

print("Step 3: Incremental PCA - Pass 1: Fitting...")
N_COMPONENTS = 50
CHUNK_SIZE = 100
ipca = IncrementalPCA(n_components=N_COMPONENTS)
n_samples = X.shape[0]
chunk_num = 0
for start in range(0, n_samples, CHUNK_SIZE):
    end = min(start + CHUNK_SIZE, n_samples)
    ipca.partial_fit(X[start:end])
    chunk_num += 1
    if chunk_num % 10 == 0:
        print("  Fitted " + str(end) + " samples...")
explained = str(round(ipca.explained_variance_ratio_.sum(), 3))
print("  Explained variance: " + explained)

print("Step 4: Incremental PCA - Pass 2: Transforming...")
transformed_chunks = []
chunk_num = 0
for start in range(0, n_samples, CHUNK_SIZE):
    end = min(start + CHUNK_SIZE, n_samples)
    transformed_chunks.append(ipca.transform(X[start:end]))
    chunk_num += 1
    if chunk_num % 10 == 0:
        print("  Transformed " + str(end) + " samples...")
X_pca = np.vstack(transformed_chunks)
del X
print("  PCA matrix: " + str(X_pca.shape))

print("Step 5: Aligning with metadata...")
meta_aligned = meta.loc[sample_order]
y = (meta_aligned["condition"] == "FLT").astype(int)
print("  " + str(len(meta_aligned)) + " samples, " + str(y.sum()) + " FLT, " + str((y == 0).sum()) + " GC")

print("Step 6: Running classifier...")
clf = RandomForestClassifier(n_estimators=100, random_state=42, n_jobs=-1)
scores = cross_val_score(clf, X_pca, y, cv=5, scoring="accuracy")
mean_acc = str(round(float(scores.mean()), 3))
std_acc = str(round(float(scores.std()), 3))
print("  Accuracy: " + mean_acc + " +/- " + std_acc)
clf_results = {
    "mean_accuracy": round(float(scores.mean()), 4),
    "std_accuracy": round(float(scores.std()), 4),
    "scores": [round(float(s), 4) for s in scores],
    "n_samples": int(len(meta_aligned)),
    "n_pca_components": N_COMPONENTS,
    "explained_variance": round(float(ipca.explained_variance_ratio_.sum()), 4),
    "note": "Random Forest on top 50 PCA components of full gene expression matrix"
}

print("Step 7: Running UMAP...")
reducer = umap_lib.UMAP(n_components=2, random_state=42, n_neighbors=30, min_dist=0.1)
embedding = reducer.fit_transform(X_pca)
print("  UMAP done: " + str(embedding.shape))

print("Step 8: Building outputs...")
umap_data = []
for i in range(len(meta_aligned)):
    row = meta_aligned.iloc[i]
    umap_data.append({
        "x": round(float(embedding[i, 0]), 4),
        "y": round(float(embedding[i, 1]), 4),
        "condition": str(row["condition"]),
        "mission": str(row["mission"]),
        "dataset": str(row["dataset"]),
        "age": int(row["age"]),
        "duration": int(row["duration"]),
        "gender": str(row["gender"]),
        "strain": str(row["strain"])
    })

viz1 = []
for mission in meta_aligned["mission"].unique():
    sub = meta_aligned[meta_aligned["mission"] == mission]
    flt = int((sub["condition"] == "FLT").sum())
    gc = int((sub["condition"] == "GC").sum())
    viz1.append({"mission": str(mission), "FLT": flt, "GC": gc, "total": flt + gc})
viz1 = sorted(viz1, key=lambda x: -x["total"])

viz2 = []
for mission in meta_aligned["mission"].unique():
    sub = meta_aligned[meta_aligned["mission"] == mission]
    viz2.append({
        "mission": str(mission),
        "samples": int(len(sub)),
        "avg_age": round(float(sub["age"].mean()), 1),
        "avg_duration": round(float(sub["duration"].mean()), 1),
        "n_female": int((sub["gender"] == "female").sum()),
        "n_male": int((sub["gender"] == "male").sum()),
        "n_facilities": int(sub["seqFacility"].nunique()),
        "n_strains": int(sub["strain"].nunique()),
        "datasets": sorted(sub["dataset"].unique().tolist())
    })
viz2 = sorted(viz2, key=lambda x: -x["samples"])

print("Step 9: Saving JSON files...")
with open("viz1_missions.json", "w") as f:
    json.dump(viz1, f)
with open("viz2_batch.json", "w") as f:
    json.dump(viz2, f)
with open("viz3_umap.json", "w") as f:
    json.dump(umap_data, f)
with open("viz4_classifier.json", "w") as f:
    json.dump(clf_results, f)

print("")
print("ALL DONE")
print("Classifier accuracy: " + str(round(float(scores.mean()), 3)) + " +/- " + str(round(float(scores.std()), 3)))
print("PCA explained variance: " + str(round(float(ipca.explained_variance_ratio_.sum()), 3)))
print("UMAP points: " + str(len(umap_data)))
print("Files saved: viz1_missions.json, viz2_batch.json, viz3_umap.json, viz4_classifier.json")