from celery import shared_task


@shared_task(name='ratings.tasks.send_due_completion_reviews', queue='notifications')
def send_due_completion_reviews():
    from ratings.completion_reviews import send_due_completion_reviews as send_reviews
    return send_reviews()
