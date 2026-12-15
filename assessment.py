LESSONS = {
    "images": (
        "Docker images",
        "IMG-01",
        "An image is a read-only template. Each run creates a new container.",
        "Three web servers can share one image.",
        "Count templates separately from runs.",
    ),
    "containers": (
        "Containers",
        "IMG-01",
        "Each running instance has a private writable layer above the image.",
        "Editing /tmp/a in one instance leaves the other instance unchanged.",
        "Which layer belongs to this instance?",
    ),
    "volumes": (
        "Volumes",
        "VOL-01",
        "A named volume stores data independently of a container. Removing a container deletes its writable layer.",
        "Mount the same named volume at /data when replacing a database container.",
        "Look for storage outside the writable layer.",
    ),
}
# Question IDs end in 0 for a foundation check and 1 or 2 for applications.
BANK = {
    "images0": (
        "What is a Docker image?",
        [
            "A running process",
            "A read-only template",
            "A writable data volume",
            "A network connecting containers",
        ],
        1,
    ),
    "images1": (
        "You run one image twice. What do you have?",
        [
            "One image and two containers",
            "Two images and one container",
            "Two images and two containers",
            "One running image with no containers",
        ],
        0,
    ),
    "images2": (
        "You delete the only container made from a local image. What remains?",
        [
            "Nothing",
            "The original image",
            "Only the container’s writable layer",
            "The image with your local edits",
        ],
        1,
    ),
    "containers0": (
        "Where do ordinary writes go without a mount?",
        [
            "The shared image",
            "The container’s own layer",
            "A new named volume",
            "A shared directory in every container",
        ],
        1,
    ),
    "containers1": (
        "Two containers share an image. You edit a local file in A. What changes in B?",
        [
            "Nothing",
            "The same file changes",
            "B restarts automatically",
            "B loses its writable layer",
        ],
        0,
    ),
    "containers2": (
        "You edit a local file in one container. Does a new container from the same image inherit the edit?",
        [
            "Yes",
            "No",
            "Only if the first container is running",
            "Only if you reuse the container name",
        ],
        1,
    ),
    "volumes0": (
        "Which storage survives container removal?",
        [
            "A named volume",
            "The writable layer",
            "A directory inside the unmounted container",
            "A temporary file in the writable layer",
        ],
        0,
    ),
    "volumes1": (
        "You replace a database container. How can it read the old mounted data?",
        [
            "Use the same image alone",
            "Attach the original named volume",
            "Reuse the container name",
            "Keep the same port mapping",
        ],
        1,
    ),
    "volumes2": (
        "A log is written outside any mount. You remove the container. Where is the log?",
        [
            "It was deleted",
            "In the original image",
            "In a new named volume",
            "In the next container you start",
        ],
        0,
    ),
}


def stats(history):
    recent = history[-5:]
    n = len(recent)
    if not n:
        return dict(state="Unassessed", count=0, gap=None)
    confidence = sum(a["confidence"] for a in recent) / n
    accuracy = 100 * sum(a["correct"] for a in recent) / n
    gap = confidence - accuracy
    last = recent[-1]
    successes = []
    for a in history:
        if not a["correct"]:
            successes = []
        elif not a["question_id"].endswith("0"):
            successes.append(a)
    mastered = any(
        a["session"] != b["session"] and a["question_id"] != b["question_id"]
        for a in successes
        for b in successes
    )
    if mastered:
        state = "Mastered"
    elif last["correct"] and any(not a["correct"] for a in history):
        state = "Improving"
    elif not last["correct"] and last["confidence"] >= 80 or n >= 3 and gap >= 25:
        state = "Possible blind spot"
    else:
        state = "Learning"
    return dict(
        state=state,
        count=n,
        gap=round(gap, 1),
        confidence=round(confidence),
        accuracy=round(accuracy),
        gap_flag=n >= 3 and gap >= 25,
    )


def graph(events):
    nodes = []
    for key, lesson in LESSONS.items():
        history = [a for a in events if a["concept"] == key]
        nodes.append(
            dict(
                id=key,
                name=lesson[0],
                source=lesson[1],
                attempts=history,
                **stats(history)
            )
        )
    return dict(
        nodes=nodes, authored=[["images", "containers"], ["containers", "volumes"]]
    )
